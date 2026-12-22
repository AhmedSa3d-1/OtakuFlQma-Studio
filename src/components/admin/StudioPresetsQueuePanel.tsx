import {
  BookmarkPlus,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  FolderArchive,
  ListTodo,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState, type MutableRefObject } from 'react';
import {
  deleteStudioPreset,
  deleteStudioQueueItem,
  enqueueStudioItem,
  listStudioPresets,
  listStudioQueueItems,
  saveStudioPreset,
  updateStudioQueueStatus,
  type StudioPresetRecord,
  type StudioQueueItemRecord,
  type StudioQueueStatus,
} from '../../firebase/studioStore';
import type { SocialAspectPreset, StudioStyleConfig } from '../../utils/socialStudioTypes';

interface StudioPresetsQueuePanelProps {
  studioKind: 'post' | 'puzzle';
  templateKind: string;
  seasonKey: string;
  aspect: SocialAspectPreset;
  style: StudioStyleConfig;
  socialHandle: string;
  suggestedTitle: string;
  caption: string;
  animeTitles: string[];
  configJson: string;
  onApplyPreset: (preset: StudioPresetRecord) => void;
  onRestoreQueueItem?: (item: StudioQueueItemRecord) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
  onBatchExportAllAspects?: () => void | Promise<void>;
  batchExporting?: boolean;
  batchExportLabel?: string;
  quickEnqueueRef?: MutableRefObject<(() => Promise<void>) | null>;
}

const STATUS_META: Record<StudioQueueStatus, { label: string; cls: string }> = {
  draft: {
    label: 'مسودة',
    cls: 'border-[#101318]/20 bg-[#EBEEF3] text-[#434956] dark:border-white/20 dark:bg-white/[0.08] dark:text-[#BEBBB5]',
  },
  ready: {
    label: 'جاهز للنشر',
    cls: 'border-[#D4AF37]/50 bg-[#D4AF37]/15 text-[#9A721E] dark:text-[#F2D27A]',
  },
  posted: {
    label: 'تم النشر ✓',
    cls: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
};

export function StudioPresetsQueuePanel({
  studioKind,
  templateKind,
  seasonKey,
  aspect,
  style,
  socialHandle,
  suggestedTitle,
  caption,
  animeTitles,
  configJson,
  onApplyPreset,
  onRestoreQueueItem,
  onToast,
  onBatchExportAllAspects,
  batchExporting = false,
  batchExportLabel = 'تصدير دفعي (4:5 · 9:16 · 1:1)',
  quickEnqueueRef,
}: StudioPresetsQueuePanelProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'presets' | 'queue'>('presets');

  const [presets, setPresets] = useState<StudioPresetRecord[]>([]);
  const [queueItems, setQueueItems] = useState<StudioQueueItemRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const [presetName, setPresetName] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);

  const [queueTitle, setQueueTitle] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [queueStatus, setQueueStatus] = useState<StudioQueueStatus>('ready');
  const [enqueuing, setEnqueuing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [loadedPresets, loadedQueue] = await Promise.all([
        listStudioPresets(),
        listStudioQueueItems(),
      ]);
      setPresets(loadedPresets);
      setQueueItems(loadedQueue);
    } catch {
      // Fallbacks handled inside studioStore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = presetName.trim() || `ثيم ${style.theme}`;
    setSavingPreset(true);
    try {
      const saved = await saveStudioPreset({
        name,
        studioScope: 'both',
        theme: style.theme,
        accentHex: style.accentHex,
        customBgStart: style.customBgStart,
        customBgEnd: style.customBgEnd,
        gradientAngle: style.gradientAngle,
        customBgImageUrl: style.customBgImageUrl,
        overlayOpacity: style.overlayOpacity,
        fontPreset: style.fontPreset,
        cardRadius: style.cardRadius,
        showLogo: style.showLogo,
        logoPosition: style.logoPosition,
        showFooter: style.showFooter,
        socialHandle,
        defaultAspect: aspect,
      });
      setPresets((prev) => [saved, ...prev.filter((p) => p.presetId !== saved.presetId)]);
      setPresetName('');
      onToast('success', `تم حفظ قالب التنسيق "${saved.name}".`);
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر حفظ القالب.');
    } finally {
      setSavingPreset(false);
    }
  };

  const handleDeletePreset = async (presetId: string) => {
    try {
      await deleteStudioPreset(presetId);
      setPresets((prev) => prev.filter((p) => p.presetId !== presetId));
      onToast('success', 'تم حذف القالب.');
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر حذف القالب.');
    }
  };

  const handleEnqueueCurrent = async (customStatus?: StudioQueueStatus) => {
    setEnqueuing(true);
    try {
      const saved = await enqueueStudioItem({
        title: (queueTitle.trim() || suggestedTitle || 'منشور استوديو').slice(0, 140),
        studioKind,
        templateKind,
        seasonKey,
        aspect,
        status: customStatus ?? queueStatus,
        scheduledDate: scheduledDate.trim() || null,
        caption,
        animeTitles,
        configJson,
      });
      setQueueItems((prev) => [saved, ...prev]);
      setQueueTitle('');
      onToast('success', `تمت جدولة "${saved.title}" في طابور النشر.`);
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر إضافة المنشور للطابور.');
    } finally {
      setEnqueuing(false);
    }
  };

  if (quickEnqueueRef) {
    quickEnqueueRef.current = () => handleEnqueueCurrent('ready');
  }

  const handleAdvanceStatus = async (item: StudioQueueItemRecord) => {
    const nextStatus: StudioQueueStatus =
      item.status === 'draft' ? 'ready' : item.status === 'ready' ? 'posted' : 'draft';
    try {
      await updateStudioQueueStatus(item.itemId, { status: nextStatus });
      setQueueItems((prev) =>
        prev.map((x) => (x.itemId === item.itemId ? { ...x, status: nextStatus } : x))
      );
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تحديث الحالة.');
    }
  };

  const handleDeleteQueueItem = async (itemId: string) => {
    try {
      await deleteStudioQueueItem(itemId);
      setQueueItems((prev) => prev.filter((x) => x.itemId !== itemId));
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر حذف العنصر.');
    }
  };

  const handleCopyQueueCaption = async (item: StudioQueueItemRecord) => {
    try {
      await navigator.clipboard.writeText(item.caption);
      setCopiedId(item.itemId);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      onToast('error', 'تعذر نسخ النص.');
    }
  };

  return (
    <div className="space-y-2.5 border-t border-[#101318]/10 pt-4 dark:border-white/10">
      {/* Quick Action Bar */}
      <div className="grid grid-cols-1 gap-2 md:flex md:flex-wrap md:items-center">
        <button
          type="button"
          onClick={() => void handleEnqueueCurrent('ready')}
          disabled={enqueuing}
          className="flex-1 min-h-[44px] md:min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#101318]/15 bg-[#F6F7F9] px-3 py-2 text-xs font-bold text-[#101318] hover:border-[#D4AF37] dark:border-white/15 dark:bg-[#101318] dark:text-white disabled:opacity-60 whitespace-nowrap"
        >
          <CalendarClock className="h-3.5 w-3.5 text-[#D4AF37]" />
          <span>{enqueuing ? 'جارٍ الإضافة...' : 'جدولة في الطابور'}</span>
        </button>

        <button
          type="button"
          onClick={() => setDrawerOpen((prev) => !prev)}
          aria-expanded={drawerOpen}
          className={`min-h-[44px] md:min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
            drawerOpen
              ? 'border-[#E60066] bg-[#E60066]/10 text-[#C80058] dark:text-[#FF8AB5]'
              : 'border-[#101318]/15 bg-white text-[#101318] hover:border-[#E60066] dark:border-white/15 dark:bg-[#181B22] dark:text-white'
          }`}
        >
          <ListTodo className="h-3.5 w-3.5" />
          <span>
            القوالب ({presets.length}) والطابور ({queueItems.length})
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${drawerOpen ? 'rotate-180' : ''}`}
          />
        </button>

        {onBatchExportAllAspects && (
          <button
            type="button"
            onClick={() => void onBatchExportAllAspects()}
            disabled={batchExporting}
            className="w-full min-h-[44px] md:min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#D4AF37]/55 bg-[#D4AF37]/12 px-3 py-2 text-xs font-bold text-[#9A721E] hover:bg-[#D4AF37]/20 dark:text-[#F2D27A] disabled:opacity-60"
          >
            <FolderArchive className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{batchExporting ? 'جارٍ تصدير المقاسات الثلاثة...' : batchExportLabel}</span>
          </button>
        )}
      </div>

      {/* Expandable Presets & Queue Panel */}
      {drawerOpen && (
        <div className="rounded-xl border border-[#101318]/12 bg-[#F6F7F9] p-3.5 space-y-3 dark:border-white/12 dark:bg-[#101318]">
          <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#EBEEF3] p-1 dark:bg-[#181B22]">
            <button
              type="button"
              onClick={() => setActiveTab('presets')}
              className={`min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 rounded-md py-2 sm:py-1.5 text-xs font-bold ${
                activeTab === 'presets'
                  ? 'bg-[#E60066] text-white'
                  : 'text-[#434956] dark:text-[#BEBBB5]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>قوالب التنسيق ({presets.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('queue')}
              className={`min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 rounded-md py-2 sm:py-1.5 text-xs font-bold ${
                activeTab === 'queue'
                  ? 'bg-[#E60066] text-white'
                  : 'text-[#434956] dark:text-[#BEBBB5]'
              }`}
            >
              <ListTodo className="h-3.5 w-3.5" />
              <span>طابور النشر ({queueItems.length})</span>
            </button>
          </div>

          {activeTab === 'presets' ? (
            <div className="space-y-3">
              <form onSubmit={handleSavePreset} className="grid grid-cols-1 gap-2 sm:flex sm:items-center">
                <input
                  type="text"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="اسم القالب (مثلاً: ستوري ساكورا)..."
                  className="min-h-[42px] md:min-h-0 flex-1 rounded-lg border border-[#101318]/15 bg-white px-3 py-2 md:py-1.5 text-xs outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#181B22]"
                />
                <button
                  type="submit"
                  disabled={savingPreset}
                  className="min-h-[42px] md:min-h-0 inline-flex items-center justify-center gap-1 rounded-lg bg-[#E60066] px-3 py-2 md:py-1.5 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60 whitespace-nowrap"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  <span>{savingPreset ? '...' : 'حفظ الحالي'}</span>
                </button>
              </form>

              {loading ? (
                <p className="py-2 text-center text-xs text-[#646B7A]">جارٍ التحميل...</p>
              ) : presets.length === 0 ? (
                <p className="py-3 text-center text-xs text-[#646B7A] dark:text-[#9297A2]">
                  لا توجد قوالب تنسيق محفوظة بعد. احفظ تنسيقك الحالي لإعادة استخدامه بضغطة واحدة.
                </p>
              ) : (
                <div className="max-h-52 overflow-y-auto space-y-1.5">
                  {presets.map((preset) => (
                    <div
                      key={preset.presetId}
                      className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-[#101318]/10 bg-white px-2.5 py-2 dark:border-white/10 dark:bg-[#181B22]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-4 w-4 shrink-0 rounded border border-white/25"
                          style={{
                            background: `linear-gradient(135deg, ${preset.accentHex}, ${preset.customBgEnd})`,
                          }}
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[#101318] dark:text-white">
                            {preset.name}
                          </p>
                          <p className="font-mono-nums text-[10px] text-[#646B7A] dark:text-[#9297A2]">
                            {preset.fontPreset} · {preset.defaultAspect}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onApplyPreset(preset)}
                          className="min-h-[38px] sm:min-h-0 rounded-md bg-[#D4AF37]/15 px-3 sm:px-2.5 py-1.5 sm:py-1 text-xs sm:text-[11px] font-bold text-[#9A721E] hover:bg-[#D4AF37]/25 dark:text-[#F2D27A]"
                        >
                          تطبيق
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeletePreset(preset.presetId)}
                          aria-label={`حذف ${preset.name}`}
                          className="inline-flex h-[38px] w-[38px] sm:h-auto sm:w-auto items-center justify-center rounded-md p-1 text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {/* Custom Date + Title Queue Adder */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={queueTitle}
                  onChange={(e) => setQueueTitle(e.target.value)}
                  placeholder={suggestedTitle || 'عنوان المنشور...'}
                  className="min-h-[44px] sm:min-h-0 sm:col-span-2 rounded-lg border border-[#101318]/15 bg-white px-3 sm:px-2.5 py-2 sm:py-1.5 text-xs outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#181B22]"
                />
                <input
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  aria-label="تاريخ النشر المجدول"
                  className="min-h-[44px] sm:min-h-0 rounded-lg border border-[#101318]/15 bg-white px-2.5 sm:px-2 py-2 sm:py-1.5 text-xs font-mono-nums outline-none focus:border-[#E60066] dark:border-white/15 dark:bg-[#181B22]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  value={queueStatus}
                  onChange={(e) => setQueueStatus(e.target.value as StudioQueueStatus)}
                  className="min-h-[44px] sm:min-h-0 rounded-lg border border-[#101318]/15 bg-white px-3 sm:px-2.5 py-2 sm:py-1.5 text-xs font-semibold dark:border-white/15 dark:bg-[#181B22]"
                >
                  <option value="ready">جاهز للنشر</option>
                  <option value="draft">مسودة</option>
                </select>
                <button
                  type="button"
                  onClick={() => void handleEnqueueCurrent()}
                  disabled={enqueuing}
                  className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#E60066] px-3 py-2 sm:py-1.5 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60"
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  <span>إضافة للطابور</span>
                </button>
              </div>

              {queueItems.length === 0 ? (
                <p className="py-3 text-center text-xs text-[#646B7A] dark:text-[#9297A2]">
                  طابور النشر فارغ حاليًا. أضف البوستات والألغاز هنا لتنظيم مواعيد نشرها.
                </p>
              ) : (
                <div className="max-h-60 overflow-y-auto space-y-1.5">
                  {queueItems.map((item) => {
                    const meta = STATUS_META[item.status] ?? STATUS_META.draft;
                    return (
                      <div
                        key={item.itemId}
                        className="rounded-lg border border-[#101318]/10 bg-white p-2.5 space-y-1.5 dark:border-white/10 dark:bg-[#181B22]"
                      >
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-[#101318] dark:text-white">
                              {item.title}
                            </p>
                            <p className="font-mono-nums text-[10px] text-[#646B7A] dark:text-[#9297A2]">
                              {item.studioKind === 'puzzle' ? 'لعبة/لغز' : 'بوست'} · {item.templateKind}
                              {item.scheduledDate ? ` · ${item.scheduledDate}` : ''}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {onRestoreQueueItem && item.configJson && (
                              <button
                                type="button"
                                onClick={() => {
                                  onRestoreQueueItem(item);
                                  setDrawerOpen(false);
                                }}
                                title="إعادة فتح هذه المسودة وتعديلها"
                                className="min-h-[38px] sm:min-h-0 rounded-md border border-[#E60066]/45 bg-[#E60066]/10 px-2.5 sm:px-2 py-1 sm:py-0.5 text-[11px] sm:text-[10px] font-bold text-[#C80058] hover:bg-[#E60066]/20 dark:text-[#FF8AB5] whitespace-nowrap"
                              >
                                فتح وتعديل
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleAdvanceStatus(item)}
                              title="انقر لتغيير الحالة"
                              className={`min-h-[38px] sm:min-h-0 rounded-md border px-2.5 sm:px-2 py-1 sm:py-0.5 text-[11px] sm:text-[10px] font-bold whitespace-nowrap ${meta.cls}`}
                            >
                              {meta.label}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCopyQueueCaption(item)}
                              title="نسخ النص"
                              className="inline-flex h-[38px] w-[38px] sm:h-auto sm:w-auto items-center justify-center rounded-md p-1 text-[#4B5563] hover:text-[#E60066] dark:text-[#BEBBB5]"
                            >
                              {copiedId === item.itemId ? (
                                <Check className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteQueueItem(item.itemId)}
                              title="حذف من الطابور"
                              className="inline-flex h-[38px] w-[38px] sm:h-auto sm:w-auto items-center justify-center rounded-md p-1 text-rose-500 hover:bg-rose-500/10"
                            >
                              <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                            </button>
                          </div>
                        </div>

                        {item.animeTitles.length > 0 && (
                          <div className="flex items-center gap-1 text-[10px] text-[#646B7A] dark:text-[#9297A2] truncate">
                            <CheckCircle2 className="h-3 w-3 shrink-0 text-[#D4AF37]" />
                            <span className="truncate">{item.animeTitles.join(' · ')}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
