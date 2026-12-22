import {
  CalendarClock,
  Download,
  FolderArchive,
  Globe,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Scan,
  Share2,
  Sparkles,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { SeasonOption } from '../../utils/season';
import { SOCIAL_ASPECT_PRESETS, type SocialAspectPreset } from '../../utils/socialStudioTypes';

export interface SubTabItem<T extends string> {
  id: T;
  label: string;
  Icon?: LucideIcon;
  badge?: number | string;
}

interface AdminSubTabBarProps<T extends string> {
  ariaLabel: string;
  tabs: ReadonlyArray<SubTabItem<T>>;
  activeTab: T;
  onChange: (id: T) => void;
  rightSlot?: ReactNode;
}

export function AdminSubTabBar<T extends string>({
  ariaLabel,
  tabs,
  activeTab,
  onChange,
  rightSlot,
}: AdminSubTabBarProps<T>) {
  return (
    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between border-b border-[#101318]/10 pb-3 dark:border-white/10">
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="no-scrollbar flex items-center gap-1.5 overflow-x-auto overscroll-x-contain rounded-xl border border-[#101318]/10 bg-[#EBEEF3]/80 p-1 dark:border-white/10 dark:bg-[#181B22]"
      >
        {tabs.map(({ id, label, Icon, badge }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(id)}
              className={`inline-flex min-h-[42px] sm:min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#E60066] text-white shadow-sm'
                  : 'text-[#434956] hover:bg-white/80 hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:bg-white/[0.06] dark:hover:text-white'
              }`}
            >
              {Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              <span>{label}</span>
              {badge !== undefined && badge !== 0 && badge !== '0' && (
                <span
                  className={`font-mono-nums rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${
                    active ? 'bg-white text-[#E60066]' : 'bg-[#E60066] text-white'
                  }`}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {rightSlot && <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>}
    </div>
  );
}

export interface StudioTabItem<T extends string> {
  id: T;
  label: string;
  Icon: LucideIcon;
}

interface StudioSeasonHeaderProps<T extends string> {
  title: string;
  titleIcon?: ReactNode;
  subtitle?: string;
  seasonMode: 'single' | 'all';
  onSeasonModeChange: (mode: 'single' | 'all') => void;
  seasonKey: string;
  onSeasonKeyChange: (key: string) => void;
  seasons: SeasonOption[];
  itemCount?: number;
  tabs?: ReadonlyArray<StudioTabItem<T>>;
  activeTab?: T;
  onTabChange?: (tab: T) => void;
  extraBottomSlot?: ReactNode;
}

export function StudioSeasonHeader<T extends string>({
  title,
  titleIcon,
  subtitle,
  seasonMode,
  onSeasonModeChange,
  seasonKey,
  onSeasonKeyChange,
  seasons,
  itemCount,
  tabs,
  activeTab,
  onTabChange,
  extraBottomSlot,
}: StudioSeasonHeaderProps<T>) {
  return (
    <div className="flex flex-col gap-3 sm:gap-4 border-b border-[#101318]/10 pb-3.5 sm:pb-5 dark:border-white/10">
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#101318] dark:text-white flex items-center gap-2">
            {titleIcon}
            <span className="truncate">{title}</span>
          </h1>
          {subtitle && (
            <p className="mt-1 hidden text-xs text-[#4B5563] sm:block dark:text-[#BEBBB5]">
              {subtitle}
            </p>
          )}
        </div>

        <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-[#101318]/15 bg-[#EBEEF3] p-0.5 dark:border-white/15 dark:bg-[#181B22]">
            <button
              type="button"
              onClick={() => onSeasonModeChange('single')}
              className={`min-h-[38px] sm:min-h-[34px] rounded-md px-2.5 py-1.5 sm:py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                seasonMode === 'single'
                  ? 'bg-white text-[#101318] shadow-sm dark:bg-[#E60066] dark:text-white'
                  : 'text-[#4B5563] dark:text-[#BEBBB5]'
              }`}
            >
              موسم محدد
            </button>
            <button
              type="button"
              onClick={() => onSeasonModeChange('all')}
              className={`min-h-[38px] sm:min-h-[34px] inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 sm:py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                seasonMode === 'all'
                  ? 'bg-white text-[#101318] shadow-sm dark:bg-[#E60066] dark:text-white'
                  : 'text-[#4B5563] dark:text-[#BEBBB5]'
              }`}
            >
              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              <span>كل المواسم</span>
            </button>
          </div>

          {seasonMode === 'single' && (
            <select
              value={seasonKey}
              onChange={(e) => onSeasonKeyChange(e.target.value)}
              aria-label="اختيار الموسم"
              className="min-h-[40px] sm:min-h-[36px] flex-1 sm:flex-initial rounded-lg border border-[#101318]/15 bg-white px-3 py-1.5 text-xs font-bold text-[#101318] outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white"
            >
              {seasons.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.labelAr} ({s.labelEn})
                </option>
              ))}
            </select>
          )}

          {typeof itemCount === 'number' && (
            <span className="font-mono-nums inline-flex min-h-[38px] sm:min-h-[36px] items-center rounded-lg border border-[#101318]/12 bg-white px-2.5 py-1 text-[11px] font-bold text-[#4B5563] dark:border-white/12 dark:bg-[#181B22] dark:text-[#BEBBB5] tabular-nums">
              {itemCount} أنمي
            </span>
          )}
        </div>
      </div>

      {tabs && activeTab !== undefined && onTabChange && (
        <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto overscroll-x-contain rounded-xl bg-[#EBEEF3] p-1.5 md:flex-wrap dark:bg-[#181B22]">
          {tabs.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                className={`inline-flex min-h-[44px] md:min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-2 md:py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#E60066] text-white shadow-sm'
                    : 'text-[#434956] hover:bg-white/70 hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:bg-white/[0.06] dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      )}

      {extraBottomSlot}
    </div>
  );
}

interface StudioSmartFillBannerProps {
  title: string;
  subtitle: string;
  buttonLabel: string;
  loadingLabel?: string;
  loading: boolean;
  onAction: () => void;
}

export function StudioSmartFillBanner({
  title,
  subtitle,
  buttonLabel,
  loadingLabel = 'جارٍ الجلب والتعبئة...',
  loading,
  onAction,
}: StudioSmartFillBannerProps) {
  return (
    <div className="rounded-xl border border-[#D4AF37]/45 bg-gradient-to-l from-[#D4AF37]/12 via-[#E60066]/8 to-transparent p-3 dark:from-[#D4AF37]/15 dark:via-[#E60066]/10">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-extrabold text-[#101318] dark:text-white flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" aria-hidden="true" />
            <span>{title}</span>
          </p>
          <p className="mt-0.5 text-[10px] text-[#4B5563] dark:text-[#BEBBB5]">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={onAction}
          disabled={loading}
          className="inline-flex min-h-[42px] sm:min-h-[38px] w-full sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#101318] px-3 py-2 text-[11px] font-extrabold text-[#F2D27A] shadow-sm transition hover:bg-[#1E2430] disabled:opacity-60 dark:bg-[#D4AF37] dark:text-[#101318] dark:hover:bg-[#E7C658] whitespace-nowrap"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{loading ? loadingLabel : buttonLabel}</span>
        </button>
      </div>
    </div>
  );
}

interface StudioSafeZoneOverlayProps {
  aspect: SocialAspectPreset;
  compact?: boolean;
}

export function StudioSafeZoneOverlay({ aspect, compact = false }: StudioSafeZoneOverlayProps) {
  return (
    <div aria-hidden="true" className="pointer-events-none select-none absolute inset-0">
      {aspect === 'story_9x16' ? (
        <>
          <div className="absolute inset-x-0 top-0 h-[13.5%] border-b border-dashed border-rose-400/90 bg-rose-500/20 flex items-end justify-center pb-1.5">
            <span className="rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-rose-200">
              واجهة الحساب / العنوان (14%)
            </span>
          </div>
          <div className="absolute inset-x-0 bottom-0 h-[19%] border-t border-dashed border-rose-400/90 bg-rose-500/20 flex items-start justify-center pt-1.5">
            <span className="rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-rose-200">
              منطقة التفاعل والوصف (19%)
            </span>
          </div>
          {!compact && (
            <>
              <div className="absolute left-0 top-[42%] bottom-[19%] w-[13%] border-r border-dashed border-amber-300/85 bg-amber-500/18 flex items-center justify-center">
                <span className="-rotate-90 whitespace-nowrap rounded bg-black/70 px-1 py-0.5 text-[9px] font-bold text-amber-200">
                  أزرار التفاعل
                </span>
              </div>
              <div className="absolute inset-x-[6%] top-[13.5%] bottom-[19%] rounded-md border-2 border-dashed border-emerald-400/85">
                <span className="absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                  المنطقة الآمنة (9:16)
                </span>
              </div>
            </>
          )}
        </>
      ) : aspect === 'portrait_4x5' ? (
        <div className="absolute inset-[6%] rounded-md border-2 border-dashed border-emerald-400/85">
          {!compact && (
            <span className="absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
              منطقة الأمان (4:5)
            </span>
          )}
        </div>
      ) : (
        <div className="absolute inset-[7%] rounded-md border-2 border-dashed border-emerald-400/85">
          {!compact && (
            <span className="absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
              منطقة الأمان (1:1)
            </span>
          )}
        </div>
      )}
    </div>
  );
}

interface StudioPreviewToolbarProps {
  leadingSlot?: ReactNode;
  titleLabel?: string;
  showSafeZones: boolean;
  onToggleSafeZones: () => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  refreshLabel?: string;
  extraButtonsSlot?: ReactNode;
}

export function StudioPreviewToolbar({
  leadingSlot,
  titleLabel,
  showSafeZones,
  onToggleSafeZones,
  focusMode,
  onToggleFocusMode,
  onRefresh,
  refreshing,
  refreshLabel = 'تحديث المعاينة',
  extraButtonsSlot,
}: StudioPreviewToolbarProps) {
  return (
    <div className="mb-3 flex flex-wrap w-full items-center justify-between gap-2 text-xs">
      {leadingSlot ?? (
        <span className="font-bold text-[#101318] dark:text-white flex items-center gap-2">
          <ImageIcon className="h-4 w-4 text-[#E60066]" aria-hidden="true" />
          <span>{titleLabel}</span>
        </span>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {extraButtonsSlot}
        <button
          type="button"
          onClick={onToggleSafeZones}
          aria-pressed={showSafeZones}
          title="دليل بصري لحدود الأمان فوق المعاينة فقط — لا يظهر في الصورة المصدّرة"
          className={`inline-flex min-h-[40px] md:min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
            showSafeZones
              ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'border-[#101318]/15 bg-white text-[#101318] hover:border-emerald-500/50 dark:border-white/15 dark:bg-[#181B22] dark:text-white'
          }`}
        >
          <Scan className="h-3.5 w-3.5" aria-hidden="true" />
          <span>حدود الأمان</span>
        </button>
        <button
          type="button"
          onClick={onToggleFocusMode}
          aria-pressed={focusMode}
          title={focusMode ? 'إظهار لوحة التحكم' : 'طي لوحة التحكم وتكبير المعاينة'}
          className={`inline-flex min-h-[40px] md:min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
            focusMode
              ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
              : 'border-[#101318]/15 bg-white text-[#101318] hover:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white'
          }`}
        >
          {focusMode ? (
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{focusMode ? 'إظهار الأدوات' : 'وضع التركيز'}</span>
        </button>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="inline-flex min-h-[40px] md:min-h-[34px] items-center gap-1.5 rounded-lg border border-[#101318]/15 bg-white px-3 py-1.5 text-[11px] font-bold text-[#101318] hover:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white whitespace-nowrap"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{refreshLabel}</span>
        </button>
      </div>
    </div>
  );
}

interface StudioMobileAspectBarProps {
  aspect: SocialAspectPreset;
  onChange: (aspect: SocialAspectPreset) => void;
  className?: string;
}

export function StudioMobileAspectBar({
  aspect,
  onChange,
  className = 'mt-3',
}: StudioMobileAspectBarProps) {
  return (
    <div className={`${className} grid w-full grid-cols-3 gap-1.5 md:hidden`}>
      {(Object.keys(SOCIAL_ASPECT_PRESETS) as SocialAspectPreset[]).map((pKey) => {
        const spec = SOCIAL_ASPECT_PRESETS[pKey];
        const active = aspect === pKey;
        return (
          <button
            key={pKey}
            type="button"
            onClick={() => onChange(pKey)}
            className={`min-h-[44px] rounded-xl border px-2 py-2 text-center transition-colors ${
              active
                ? 'border-[#E60066] bg-[#E60066]/12 text-[#C80058] dark:text-[#FF8AB5]'
                : 'border-[#101318]/12 bg-white text-[#4B5563] dark:border-white/12 dark:bg-[#181B22] dark:text-[#BEBBB5]'
            }`}
          >
            <span className="block text-[11px] font-bold whitespace-nowrap">{spec.shortLabel}</span>
            <span className="block font-mono-nums text-[10px] opacity-80">{spec.ratioLabel}</span>
          </button>
        );
      })}
    </div>
  );
}

interface StudioPreviewActionDockProps {
  primaryLabel: string;
  onPrimary: () => void;
  primaryDisabled?: boolean;
  secondaryLabel: string;
  onSecondary: () => void;
  secondaryDisabled?: boolean;
  secondaryIcon?: 'share' | 'zip';
  zipLabel: string;
  onZip: () => void;
  zipDisabled?: boolean;
  thirdIcon?: LucideIcon;
  thirdLabel?: string;
  onThird?: () => void;
  onQueue: () => void;
}

export function StudioPreviewActionDock({
  primaryLabel,
  onPrimary,
  primaryDisabled,
  secondaryLabel,
  onSecondary,
  secondaryDisabled,
  secondaryIcon = 'share',
  zipLabel,
  onZip,
  zipDisabled,
  thirdIcon: ThirdIcon,
  thirdLabel,
  onThird,
  onQueue,
}: StudioPreviewActionDockProps) {
  return (
    <div className="mt-3 w-full space-y-2 border-t border-[#101318]/10 pt-3 xl:hidden dark:border-white/10">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onPrimary}
          disabled={primaryDisabled}
          className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-[#E60066] px-3 py-2 text-xs font-extrabold text-white shadow-sm transition-colors hover:bg-[#FF1A75] disabled:opacity-60 whitespace-nowrap"
        >
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{primaryLabel}</span>
        </button>

        {secondaryIcon === 'zip' ? (
          <button
            type="button"
            onClick={onSecondary}
            disabled={secondaryDisabled}
            className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-[#D4AF37]/55 bg-[#D4AF37]/15 px-3 py-2 text-xs font-extrabold text-[#9A721E] transition-colors hover:bg-[#D4AF37]/25 disabled:opacity-60 dark:text-[#F2D27A] whitespace-nowrap"
          >
            <FolderArchive className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{secondaryLabel}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onSecondary}
            disabled={secondaryDisabled}
            className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-[#101318]/15 bg-white px-3 py-2 text-xs font-extrabold text-[#101318] transition-colors hover:border-[#E60066] disabled:opacity-60 dark:border-white/15 dark:bg-[#181B22] dark:text-white whitespace-nowrap"
          >
            <Share2 className="h-4 w-4 shrink-0 text-[#E60066]" aria-hidden="true" />
            <span>{secondaryLabel}</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {onThird && ThirdIcon && thirdLabel ? (
          <button
            type="button"
            onClick={onThird}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#101318]/15 bg-white px-3 py-2 text-xs font-bold text-[#101318] transition-colors hover:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white whitespace-nowrap"
          >
            <ThirdIcon className="h-4 w-4 shrink-0 text-[#E60066]" aria-hidden="true" />
            <span>{thirdLabel}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onZip}
            disabled={zipDisabled}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#D4AF37]/55 bg-[#D4AF37]/12 px-3 py-2 text-xs font-bold text-[#9A721E] transition-colors hover:bg-[#D4AF37]/20 disabled:opacity-60 dark:text-[#F2D27A] whitespace-nowrap"
          >
            <FolderArchive className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{zipLabel}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onQueue}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#101318]/12 bg-white px-3 py-2 text-xs font-bold text-[#434956] transition-colors hover:border-[#D4AF37] dark:border-white/12 dark:bg-[#181B22] dark:text-[#F2D27A] whitespace-nowrap"
        >
          <CalendarClock className="h-4 w-4 shrink-0 text-[#D4AF37]" aria-hidden="true" />
          <span>إضافة للطابور</span>
        </button>
      </div>
    </div>
  );
}
