import {
  ChevronDown,
  Download,
  Image as ImageIcon,
  LayoutGrid,
  Palette,
  Redo2,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import type { AnimePostLayoutId } from '../../types/anime';
import {
  DEFAULT_STUDIO_STYLE,
  SOCIAL_ASPECT_PRESETS,
  STUDIO_THEME_PALETTES,
  type SocialAspectPreset,
  type StudioFontPreset,
  type StudioLogoPosition,
  type StudioStyleConfig,
  type StudioThemeId,
} from '../../utils/socialStudioTypes';

export type StudioControlTab = 'content' | 'style' | 'export';

interface StudioStyleControlsProps {
  aspect: SocialAspectPreset;
  onAspectChange: (aspect: SocialAspectPreset) => void;
  style: StudioStyleConfig;
  onStyleChange: (next: StudioStyleConfig) => void;
  socialHandle: string;
  onSocialHandleChange: (handle: string) => void;
  onError?: (message: string) => void;
  layoutId?: AnimePostLayoutId;
  onLayoutChange?: (layout: AnimePostLayoutId) => void;
  layoutOptions?: ReadonlyArray<{ id: AnimePostLayoutId; label: string; subtitle: string }>;
  contentSlot?: ReactNode;
  exportSlot?: ReactNode;
  activeTab?: StudioControlTab;
  onTabChange?: (tab: StudioControlTab) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
}

const FONT_OPTIONS: Array<{ id: StudioFontPreset; label: string }> = [
  { id: 'changa', label: 'Changa' },
  { id: 'alexandria', label: 'Alexandria' },
  { id: 'ibm_arabic', label: 'IBM Arabic' },
];

const LOGO_POSITIONS: Array<{ id: StudioLogoPosition; label: string }> = [
  { id: 'top_right', label: 'أعلى اليمين' },
  { id: 'top_center', label: 'المنتصف' },
  { id: 'top_left', label: 'أعلى اليسار' },
];

const CONTROL_TABS: Array<{ id: StudioControlTab; label: string; Icon: typeof SlidersHorizontal }> = [
  { id: 'content', label: 'المحتوى', Icon: SlidersHorizontal },
  { id: 'style', label: 'التخطيط والستايل', Icon: Palette },
  { id: 'export', label: 'التصدير', Icon: Download },
];

async function compressBackgroundImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('ملف الصورة غير صالح.'));
      img.onload = () => {
        const maxDim = 1080;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(64, Math.round((img.width || maxDim) * scale));
        const h = Math.max(64, Math.round((img.height || maxDim) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('تعذر معالجة الصورة.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', 0.76);
        if (compressed.length > 245000) {
          resolve(canvas.toDataURL('image/jpeg', 0.56));
        } else {
          resolve(compressed);
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function StudioStyleControls({
  aspect,
  onAspectChange,
  style,
  onStyleChange,
  socialHandle,
  onSocialHandleChange,
  onError,
  layoutId,
  onLayoutChange,
  layoutOptions,
  contentSlot,
  exportSlot,
  activeTab: controlledTab,
  onTabChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: StudioStyleControlsProps) {
  const [internalTab, setInternalTab] = useState<StudioControlTab>('content');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const currentTab: StudioControlTab = controlledTab ?? internalTab;
  const setTab = (tab: StudioControlTab) => {
    if (onTabChange) {
      onTabChange(tab);
    } else {
      setInternalTab(tab);
    }
  };

  const selectTheme = (themeId: StudioThemeId) => {
    const palette = STUDIO_THEME_PALETTES[themeId] ?? STUDIO_THEME_PALETTES.crimson;
    onStyleChange({
      ...style,
      theme: themeId,
      accentHex: palette.accentHex,
      customBgStart: palette.bgStart,
      customBgEnd: palette.bgEnd,
    });
  };

  const handleUploadBg = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressBackgroundImageFile(file);
      onStyleChange({
        ...style,
        customBgImageUrl: dataUrl,
      });
    } catch (err) {
      onError?.((err as Error).message || 'تعذر تحميل صورة الخلفية.');
    }
  };

  return (
    <div className="space-y-4">
      {/* 3-Tab Segmented Control + Optional Undo/Redo */}
      <div className="flex items-center gap-1.5">
        <div
          role="tablist"
          aria-label="أقسام التحكم في الاستوديو"
          className="no-scrollbar flex flex-1 items-center gap-1 overflow-x-auto overscroll-x-contain rounded-xl border border-[#101318]/10 bg-[#F2F4F8] p-1 md:grid md:grid-cols-3 md:overflow-visible dark:border-white/10 dark:bg-[#101318]"
        >
          {CONTROL_TABS.map(({ id, label, Icon }) => {
            const active = currentTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(id)}
                className={`inline-flex min-h-[42px] md:min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 md:px-2 py-2 md:py-1.5 text-xs md:text-[11px] font-bold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#E60066] text-white shadow-sm'
                    : 'text-[#434956] hover:bg-white/70 hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:bg-white/[0.06] dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {(onUndo || onRedo) && (
          <div className="flex shrink-0 items-center gap-1 rounded-xl border border-[#101318]/10 bg-[#F2F4F8] p-1 dark:border-white/10 dark:bg-[#101318]">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title="تراجع (Ctrl+Z)"
              aria-label="تراجع"
              className="inline-flex h-[42px] w-[40px] md:h-[38px] md:w-[36px] items-center justify-center rounded-lg bg-white text-[#101318] transition-colors hover:bg-[#E60066] hover:text-white disabled:opacity-35 disabled:hover:bg-white disabled:hover:text-[#101318] dark:bg-[#181B22] dark:text-white dark:disabled:hover:bg-[#181B22]"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              title="إعادة (Ctrl+Shift+Z)"
              aria-label="إعادة"
              className="inline-flex h-[42px] w-[40px] md:h-[38px] md:w-[36px] items-center justify-center rounded-lg bg-white text-[#101318] transition-colors hover:bg-[#E60066] hover:text-white disabled:opacity-35 disabled:hover:bg-white disabled:hover:text-[#101318] dark:bg-[#181B22] dark:text-white dark:disabled:hover:bg-[#181B22]"
            >
              <Redo2 className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Tab 1: Content */}
      <div className={currentTab === 'content' ? 'space-y-4' : 'hidden'} role="tabpanel">
        {contentSlot}

        {/* Handle + Basic Brand Visibility */}
        <div className="space-y-3 border-t border-[#101318]/10 pt-3.5 dark:border-white/10">
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#101318] dark:text-white">
              معرف الحساب (Watermark)
            </label>
            <input
              type="text"
              dir="ltr"
              value={socialHandle}
              onChange={(e) => onSocialHandleChange(e.target.value)}
              className="min-h-[44px] md:min-h-[38px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-base md:text-xs font-semibold text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#101318] dark:text-white"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-[#101318] dark:text-[#E5E3DE]">
            <label className="inline-flex min-h-[44px] md:min-h-0 cursor-pointer items-center gap-2 md:gap-1.5">
              <input
                type="checkbox"
                checked={style.showLogo}
                onChange={(e) => onStyleChange({ ...style, showLogo: e.target.checked })}
                className="h-5 w-5 md:h-auto md:w-auto"
              />
              <span>إظهار الشعار</span>
            </label>
            <label className="inline-flex min-h-[44px] md:min-h-0 cursor-pointer items-center gap-2 md:gap-1.5">
              <input
                type="checkbox"
                checked={style.showFooter}
                onChange={(e) => onStyleChange({ ...style, showFooter: e.target.checked })}
                className="h-5 w-5 md:h-auto md:w-auto"
              />
              <span>الشريط السفلي</span>
            </label>
          </div>
        </div>
      </div>

      {/* Tab 2: Layout & Style */}
      <div className={currentTab === 'style' ? 'space-y-4' : 'hidden'} role="tabpanel">
        {/* Aspect Ratio Selector */}
        <div>
          <label className="mb-1.5 block text-xs font-bold text-[#101318] dark:text-white">
            مقاس التصميم
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(SOCIAL_ASPECT_PRESETS) as SocialAspectPreset[]).map((pKey) => {
              const spec = SOCIAL_ASPECT_PRESETS[pKey];
              const active = aspect === pKey;
              return (
                <button
                  key={pKey}
                  type="button"
                  onClick={() => onAspectChange(pKey)}
                  className={`min-h-[44px] rounded-lg border px-2 py-2 text-center transition-colors ${
                    active
                      ? 'border-[#E60066] bg-[#E60066]/10 text-[#C80058] dark:text-[#FF8AB5]'
                      : 'border-[#101318]/12 text-[#4B5563] hover:border-[#101318]/30 dark:border-white/12 dark:text-[#BEBBB5]'
                  }`}
                >
                  <span className="block text-xs font-bold whitespace-nowrap">{spec.shortLabel}</span>
                  <span className="block font-mono-nums text-[10px] opacity-80">{spec.ratioLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Structural Layout Template Selector (optional) */}
        {layoutOptions && layoutOptions.length > 0 && onLayoutChange && (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-xs font-bold text-[#101318] dark:text-white">
                <LayoutGrid className="h-3.5 w-3.5 text-[#E60066]" />
                <span>تخطيط التصميم (Layout)</span>
              </label>
              <span className="text-[11px] font-semibold text-[#646B7A] dark:text-[#BEBBB5]">
                {layoutOptions.find((opt) => opt.id === layoutId)?.label ?? layoutOptions[0].label}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {layoutOptions.map((opt) => {
                const active = (layoutId ?? 'classic') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onLayoutChange(opt.id)}
                    aria-pressed={active}
                    className={`min-h-[46px] rounded-lg border px-2.5 py-2 text-right transition-colors ${
                      active
                        ? 'border-[#E60066] bg-[#E60066]/10 text-[#C80058] dark:text-[#FF8AB5]'
                        : 'border-[#101318]/12 bg-[#F6F7F9]/60 text-[#4B5563] hover:border-[#101318]/30 dark:border-white/12 dark:bg-[#101318]/60 dark:text-[#BEBBB5] dark:hover:border-white/30'
                    }`}
                  >
                    <span className="block truncate text-[11px] font-bold">{opt.label}</span>
                    <span className="block truncate text-[10px] opacity-75">{opt.subtitle}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Rich 9-Theme Swatch Matrix */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="flex items-center gap-1.5 text-xs font-bold text-[#101318] dark:text-white">
              <Palette className="h-3.5 w-3.5 text-[#D4AF37]" />
              <span>الثيم اللوني</span>
            </label>
            <span className="text-[11px] font-semibold text-[#646B7A] dark:text-[#BEBBB5]">
              {STUDIO_THEME_PALETTES[style.theme]?.label}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {(Object.keys(STUDIO_THEME_PALETTES) as StudioThemeId[]).map((themeId) => {
              const pal = STUDIO_THEME_PALETTES[themeId];
              const active = style.theme === themeId;
              return (
                <button
                  key={themeId}
                  type="button"
                  onClick={() => selectTheme(themeId)}
                  className={`inline-flex min-h-[42px] md:min-h-0 items-center gap-1.5 rounded-lg border px-2 py-2 md:py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#9A721E] dark:text-[#F2D27A]'
                      : 'border-[#101318]/12 text-[#4B5563] hover:border-[#101318]/25 dark:border-white/12 dark:text-[#BEBBB5]'
                  }`}
                >
                  <span
                    className="h-3 w-3 shrink-0 rounded-sm border border-white/25"
                    style={{
                      background: `linear-gradient(135deg, ${pal.accentHex}, ${pal.bgEnd})`,
                    }}
                  />
                  <span className="truncate">{pal.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Accordion 1: Custom Colors & Background */}
        <details className="group rounded-xl border border-[#101318]/12 bg-[#F6F7F9] dark:border-white/12 dark:bg-[#101318]">
          <summary className="flex min-h-[46px] cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-[#101318] select-none dark:text-white [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-[#E60066]" aria-hidden="true" />
              <span>ألوان وخلفية مخصصة</span>
            </span>
            <span className="flex items-center gap-2">
              <span className="font-mono-nums text-[10px] font-semibold text-[#646B7A] dark:text-[#BEBBB5]">
                {style.customBgImageUrl ? 'صورة مخصصة' : `${style.cardRadius}px · ${style.gradientAngle}°`}
              </span>
              <ChevronDown
                className="h-4 w-4 text-[#646B7A] transition-transform group-open:rotate-180 dark:text-[#BEBBB5]"
                aria-hidden="true"
              />
            </span>
          </summary>

          <div className="space-y-3.5 border-t border-[#101318]/10 p-3.5 dark:border-white/10">
            {/* Custom Colors */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="block text-[11px] font-bold text-[#101318] dark:text-white">
                <span className="mb-1 block">لون التمييز</span>
                <div className="flex min-h-[44px] md:min-h-[36px] items-center gap-2 md:gap-1.5 rounded-lg border border-[#101318]/12 bg-white px-2.5 md:px-2 py-1.5 md:py-1 dark:border-white/12 dark:bg-[#181B22]">
                  <input
                    type="color"
                    value={style.accentHex}
                    onChange={(e) =>
                      onStyleChange({ ...style, theme: 'custom', accentHex: e.target.value })
                    }
                    className="h-7 w-7 md:h-6 md:w-6 cursor-pointer border-0 bg-transparent p-0"
                  />
                  <span className="font-mono-nums text-xs md:text-[10px] uppercase">{style.accentHex}</span>
                </div>
              </label>

              <label className="block text-[11px] font-bold text-[#101318] dark:text-white">
                <span className="mb-1 block">بداية الخلفية</span>
                <div className="flex min-h-[44px] md:min-h-[36px] items-center gap-2 md:gap-1.5 rounded-lg border border-[#101318]/12 bg-white px-2.5 md:px-2 py-1.5 md:py-1 dark:border-white/12 dark:bg-[#181B22]">
                  <input
                    type="color"
                    value={style.customBgStart}
                    onChange={(e) =>
                      onStyleChange({ ...style, theme: 'custom', customBgStart: e.target.value })
                    }
                    className="h-7 w-7 md:h-6 md:w-6 cursor-pointer border-0 bg-transparent p-0"
                  />
                  <span className="font-mono-nums text-xs md:text-[10px] uppercase">{style.customBgStart}</span>
                </div>
              </label>

              <label className="block text-[11px] font-bold text-[#101318] dark:text-white">
                <span className="mb-1 block">نهاية الخلفية</span>
                <div className="flex min-h-[44px] md:min-h-[36px] items-center gap-2 md:gap-1.5 rounded-lg border border-[#101318]/12 bg-white px-2.5 md:px-2 py-1.5 md:py-1 dark:border-white/12 dark:bg-[#181B22]">
                  <input
                    type="color"
                    value={style.customBgEnd}
                    onChange={(e) =>
                      onStyleChange({ ...style, theme: 'custom', customBgEnd: e.target.value })
                    }
                    className="h-7 w-7 md:h-6 md:w-6 cursor-pointer border-0 bg-transparent p-0"
                  />
                  <span className="font-mono-nums text-xs md:text-[10px] uppercase">{style.customBgEnd}</span>
                </div>
              </label>
            </div>

            {/* Gradient Angle + Card Radius */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
                  <span>زاوية التدرج</span>
                  <span className="font-mono-nums text-[#E60066]">{style.gradientAngle}°</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={360}
                  step={5}
                  value={style.gradientAngle}
                  onChange={(e) =>
                    onStyleChange({ ...style, gradientAngle: Number(e.target.value) })
                  }
                  className="w-full accent-[#E60066]"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
                  <span>انحناء البطاقات</span>
                  <span className="font-mono-nums text-[#D4AF37]">{style.cardRadius}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={40}
                  step={2}
                  value={style.cardRadius}
                  onChange={(e) =>
                    onStyleChange({ ...style, cardRadius: Number(e.target.value) })
                  }
                  className="w-full accent-[#D4AF37]"
                />
              </div>
            </div>

            {/* Background Image URL / Upload + Dimming */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-bold">
                  <ImageIcon className="h-3.5 w-3.5 text-[#E60066]" aria-hidden="true" />
                  <span>صورة خلفية مخصصة (اختياري)</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleUploadBg}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-[40px] md:min-h-[32px] items-center gap-1 rounded-md border border-[#101318]/15 bg-white px-2.5 md:px-2 py-1.5 md:py-1 text-[11px] font-bold text-[#101318] hover:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white whitespace-nowrap"
                  >
                    <Upload className="h-3 w-3" aria-hidden="true" />
                    <span>رفع صورة</span>
                  </button>
                  {style.customBgImageUrl && (
                    <button
                      type="button"
                      onClick={() => onStyleChange({ ...style, customBgImageUrl: null })}
                      className="inline-flex min-h-[40px] md:min-h-[32px] items-center gap-1 rounded-md border border-rose-500/35 px-2.5 md:px-2 py-1.5 md:py-1 text-[11px] font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      <span>إزالة</span>
                    </button>
                  )}
                </div>
              </div>

              <input
                type="url"
                dir="ltr"
                value={style.customBgImageUrl?.startsWith('data:') ? '' : style.customBgImageUrl || ''}
                onChange={(e) =>
                  onStyleChange({
                    ...style,
                    customBgImageUrl: e.target.value.trim() || null,
                  })
                }
                placeholder={
                  style.customBgImageUrl?.startsWith('data:')
                    ? 'تم رفع صورة محلية مضغوطة ✓'
                    : 'https://example.com/background.jpg'
                }
                className="min-h-[44px] md:min-h-[36px] w-full rounded-lg border border-[#101318]/15 bg-white px-3 py-2 md:py-1.5 text-base md:text-xs outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#181B22]"
              />

              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
                  <span>تعتيم الخلفية فوق الصورة</span>
                  <span className="font-mono-nums">{Math.round(style.overlayOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.9}
                  step={0.05}
                  value={style.overlayOpacity}
                  onChange={(e) =>
                    onStyleChange({ ...style, overlayOpacity: Number(e.target.value) })
                  }
                  className="w-full accent-[#E60066]"
                />
              </div>
            </div>
          </div>
        </details>

        {/* Accordion 2: Logo, Focal Crop/Pan, Fonts & Reset */}
        <details className="group rounded-xl border border-[#101318]/12 bg-[#F6F7F9] dark:border-white/12 dark:bg-[#101318]">
          <summary className="flex min-h-[46px] cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-[#101318] select-none dark:text-white [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
              <span>الشعار، القص والتكبير والخطوط</span>
            </span>
            <span className="flex items-center gap-2">
              <span className="font-mono-nums text-[10px] font-semibold text-[#646B7A] dark:text-[#BEBBB5]">
                {FONT_OPTIONS.find((f) => f.id === style.fontPreset)?.label ?? 'Changa'} ·{' '}
                {Math.round((style.imageZoom ?? 1) * 100)}%
              </span>
              <ChevronDown
                className="h-4 w-4 text-[#646B7A] transition-transform group-open:rotate-180 dark:text-[#BEBBB5]"
                aria-hidden="true"
              />
            </span>
          </summary>

          <div className="space-y-3.5 border-t border-[#101318]/10 p-3.5 dark:border-white/10">
            {/* Logo Scale */}
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
                <span>حجم اللوجو (يطبق على كل القوالب)</span>
                <span className="font-mono-nums text-[#E60066]">
                  {Math.round((style.logoScale ?? 1) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.8}
                step={0.05}
                disabled={!style.showLogo}
                value={style.logoScale ?? 1}
                onChange={(e) =>
                  onStyleChange({ ...style, logoScale: Number(e.target.value) })
                }
                className="w-full accent-[#E60066] disabled:opacity-40"
              />
              <div className="mt-1.5 grid grid-cols-4 gap-1">
                {[
                  { label: 'صغير', value: 0.8 },
                  { label: 'عادي', value: 1.0 },
                  { label: 'كبير', value: 1.3 },
                  { label: 'ضخم', value: 1.6 },
                ].map((preset) => {
                  const active = Math.abs((style.logoScale ?? 1) - preset.value) < 0.04;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={!style.showLogo}
                      onClick={() => onStyleChange({ ...style, logoScale: preset.value })}
                      className={`min-h-[38px] md:min-h-[30px] rounded-md border text-[11px] font-bold transition-colors disabled:opacity-40 ${
                        active
                          ? 'border-[#E60066] bg-[#E60066] text-white'
                          : 'border-[#101318]/12 bg-white text-[#434956] dark:border-white/12 dark:bg-[#181B22] dark:text-[#BEBBB5]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Focal Crop & Pan */}
            <div className="space-y-2 border-t border-[#101318]/10 pt-2.5 dark:border-white/10">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#101318] dark:text-white">
                  تحريك وتكبير الصورة داخل الإطار
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onStyleChange({
                      ...style,
                      imageZoom: 1,
                      imageOffsetX: 0,
                      imageOffsetY: 0,
                    })
                  }
                  className="inline-flex min-h-[36px] md:min-h-0 items-center rounded-md px-2 py-1 md:p-0 text-[11px] md:text-[10px] font-bold text-[#E60066] hover:underline"
                >
                  ضبط تلقائي
                </button>
              </div>
              <div>
                <div className="mb-0.5 flex items-center justify-between text-[10px] font-bold text-[#434956] dark:text-[#BEBBB5]">
                  <span>تكبير الصورة (Zoom)</span>
                  <span className="font-mono-nums">{Math.round((style.imageZoom ?? 1) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={2.2}
                  step={0.05}
                  value={style.imageZoom ?? 1}
                  onChange={(e) =>
                    onStyleChange({ ...style, imageZoom: Number(e.target.value) })
                  }
                  className="w-full accent-[#D4AF37]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <div className="mb-0.5 flex items-center justify-between text-[10px] font-bold text-[#434956] dark:text-[#BEBBB5]">
                    <span>أفقي (يسار/يمين)</span>
                    <span className="font-mono-nums">{style.imageOffsetX ?? 0}%</span>
                  </div>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    step={2}
                    value={style.imageOffsetX ?? 0}
                    onChange={(e) =>
                      onStyleChange({ ...style, imageOffsetX: Number(e.target.value) })
                    }
                    className="w-full accent-[#D4AF37]"
                  />
                </div>
                <div>
                  <div className="mb-0.5 flex items-center justify-between text-[10px] font-bold text-[#434956] dark:text-[#BEBBB5]">
                    <span>رأسي (أعلى/أسفل)</span>
                    <span className="font-mono-nums">{style.imageOffsetY ?? 0}%</span>
                  </div>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    step={2}
                    value={style.imageOffsetY ?? 0}
                    onChange={(e) =>
                      onStyleChange({ ...style, imageOffsetY: Number(e.target.value) })
                    }
                    className="w-full accent-[#D4AF37]"
                  />
                </div>
              </div>
            </div>

            {/* Scrim Darkness behind text */}
            <div className="border-t border-[#101318]/10 pt-2.5 dark:border-white/10">
              <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
                <span>غمقان التعتيم خلف النصوص</span>
                <span className="font-mono-nums">
                  {Math.round((style.scrimOpacity ?? 0.8) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={style.scrimOpacity ?? 0.8}
                onChange={(e) =>
                  onStyleChange({ ...style, scrimOpacity: Number(e.target.value) })
                }
                className="w-full accent-[#E60066]"
              />
            </div>

            {/* Font Preset + Logo Position */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-[#101318]/10 pt-2.5 dark:border-white/10">
              <div>
                <span className="mb-1 block text-[11px] font-bold">نمط الخط العربي</span>
                <div className="grid grid-cols-3 gap-1">
                  {FONT_OPTIONS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onStyleChange({ ...style, fontPreset: f.id })}
                      className={`min-h-[42px] md:min-h-[34px] rounded-md border px-1.5 py-2 md:py-1.5 text-[11px] font-bold whitespace-nowrap ${
                        style.fontPreset === f.id
                          ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                          : 'border-[#101318]/12 bg-white dark:border-white/12 dark:bg-[#181B22]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-bold">موضع الشعار</span>
                <div className="grid grid-cols-3 gap-1">
                  {LOGO_POSITIONS.map((pos) => (
                    <button
                      key={pos.id}
                      type="button"
                      disabled={!style.showLogo}
                      onClick={() => onStyleChange({ ...style, logoPosition: pos.id })}
                      className={`min-h-[42px] md:min-h-[34px] rounded-md border px-1.5 py-2 md:py-1.5 text-[11px] font-bold whitespace-nowrap disabled:opacity-45 ${
                        style.logoPosition === pos.id
                          ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#9A721E] dark:text-[#F2D27A]'
                          : 'border-[#101318]/12 bg-white dark:border-white/12 dark:bg-[#181B22]'
                      }`}
                    >
                      {pos.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Toggles + Reset */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#101318]/10 pt-2.5 text-xs font-semibold dark:border-white/10">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex min-h-[44px] md:min-h-0 cursor-pointer items-center gap-2 md:gap-1.5">
                  <input
                    type="checkbox"
                    checked={style.showLogo}
                    onChange={(e) => onStyleChange({ ...style, showLogo: e.target.checked })}
                    className="h-5 w-5 md:h-auto md:w-auto"
                  />
                  <span>إظهار الشعار</span>
                </label>
                <label className="inline-flex min-h-[44px] md:min-h-0 cursor-pointer items-center gap-2 md:gap-1.5">
                  <input
                    type="checkbox"
                    checked={style.showFooter}
                    onChange={(e) => onStyleChange({ ...style, showFooter: e.target.checked })}
                    className="h-5 w-5 md:h-auto md:w-auto"
                  />
                  <span>الشريط السفلي</span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => onStyleChange({ ...DEFAULT_STUDIO_STYLE })}
                className="inline-flex min-h-[42px] md:min-h-[34px] items-center gap-1 rounded-md border border-[#101318]/15 bg-white px-3 md:px-2.5 py-2 md:py-1 text-xs md:text-[11px] font-bold text-[#4B5563] hover:text-[#101318] dark:border-white/15 dark:bg-[#181B22] dark:text-[#BEBBB5] dark:hover:text-white whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5 md:h-3 md:w-3" aria-hidden="true" />
                <span>استعادة الافتراضي</span>
              </button>
            </div>
          </div>
        </details>
      </div>

      {/* Tab 3: Export */}
      <div className={currentTab === 'export' ? 'space-y-4' : 'hidden'} role="tabpanel">
        {exportSlot ?? (
          <div className="rounded-xl border border-[#101318]/12 bg-[#F6F7F9] p-4 text-xs text-[#4B5563] dark:border-white/12 dark:bg-[#101318] dark:text-[#BEBBB5]">
            <p className="font-bold text-[#101318] dark:text-white">
              المقاس المحدد: {SOCIAL_ASPECT_PRESETS[aspect].shortLabel} (
              {SOCIAL_ASPECT_PRESETS[aspect].ratioLabel})
            </p>
            <p className="mt-1 opacity-80">استخدم أزرار التصدير لحفظ الصورة النهائية أو حزمة المقاسات.</p>
          </div>
        )}
      </div>
    </div>
  );
}
