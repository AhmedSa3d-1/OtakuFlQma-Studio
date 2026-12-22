import {
  AlertCircle,
  Archive,
  CalendarDays,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Layers,
  Lock,
  Plus,
  Sparkles,
  Unlock,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AdminRole,
  AnimeItem,
  SeasonLifecycleStatus,
  SeasonName,
} from '../../types/anime';
import {
  createAdminSeason,
  fetchAdminSeasons,
  fetchSeasonData,
  updateAdminSeason,
  type AdminSeasonEnriched,
} from '../../utils/api';
import { getDisplayTitle } from '../../utils/animeFilter';
import type { WeekdayKey } from '../../types/anime';
import { canEditContent, canManageAdmin } from './adminTypes';

interface AdminSeasonsManagerProps {
  token: string;
  role: AdminRole;
  activeSeasonKey: string;
  isCloudConnected?: boolean;
  onSeasonChanged: () => void;
  onJumpToAnimeSeason: (seasonKey: string) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const SEASON_NAMES: Array<{ value: SeasonName; labelAr: string }> = [
  { value: 'WINTER', labelAr: 'شتاء' },
  { value: 'SPRING', labelAr: 'ربيع' },
  { value: 'SUMMER', labelAr: 'صيف' },
  { value: 'FALL', labelAr: 'خريف' },
];

const LIFECYCLE_LABELS: Record<SeasonLifecycleStatus, string> = {
  upcoming: 'قادم',
  active: 'الموسم الحالي',
  finished: 'منتهي',
  archived: 'مؤرشف',
};

const LIFECYCLE_CLASSES: Record<SeasonLifecycleStatus, string> = {
  upcoming: 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300',
  active: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  finished: 'border-slate-400/40 bg-slate-500/15 text-slate-700 dark:text-slate-300',
  archived: 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300',
};

const WEEKDAY_ORDER: Array<{ key: WeekdayKey; label: string }> = [
  { key: 'saturday', label: 'السبت' },
  { key: 'sunday', label: 'الأحد' },
  { key: 'monday', label: 'الاثنين' },
  { key: 'tuesday', label: 'الثلاثاء' },
  { key: 'wednesday', label: 'الأربعاء' },
  { key: 'thursday', label: 'الخميس' },
  { key: 'friday', label: 'الجمعة' },
  { key: 'tba', label: 'غير محدد' },
];

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const PRESET_2027_SEASONS: Array<{
  seasonKey: string;
  seasonName: SeasonName;
  year: number;
  labelAr: string;
  labelEn: string;
  sortOrder: number;
}> = [
  { seasonKey: 'WINTER_2027', seasonName: 'WINTER', year: 2027, labelAr: 'شتاء 2027', labelEn: 'Winter 2027', sortOrder: 1 },
  { seasonKey: 'SPRING_2027', seasonName: 'SPRING', year: 2027, labelAr: 'ربيع 2027', labelEn: 'Spring 2027', sortOrder: 2 },
  { seasonKey: 'SUMMER_2027', seasonName: 'SUMMER', year: 2027, labelAr: 'صيف 2027', labelEn: 'Summer 2027', sortOrder: 3 },
  { seasonKey: 'FALL_2027', seasonName: 'FALL', year: 2027, labelAr: 'خريف 2027', labelEn: 'Fall 2027', sortOrder: 4 },
];

export function AdminSeasonsManager({
  token,
  role,
  activeSeasonKey,
  isCloudConnected = true,
  onSeasonChanged,
  onJumpToAnimeSeason,
  onToast,
}: AdminSeasonsManagerProps) {
  const [seasons, setSeasons] = useState<AdminSeasonEnriched[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'list' | 'calendar'>('list');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'hidden' | 'archived'>('all');
  const [confirmHideSeason, setConfirmHideSeason] = useState<AdminSeasonEnriched | null>(null);
  const [togglingHideKey, setTogglingHideKey] = useState<string | null>(null);
  const [quickCreatingKey, setQuickCreatingKey] = useState<string | null>(null);

  // Create Modal
  const [showCreate, setShowCreate] = useState(false);
  const [newSeasonName, setNewSeasonName] = useState<SeasonName>('SPRING');
  const [newYear, setNewYear] = useState(2028);
  const [newLabelAr, setNewLabelAr] = useState('');
  const [newLabelEn, setNewLabelEn] = useState('');
  const [newStatus, setNewStatus] = useState<SeasonLifecycleStatus>('upcoming');
  const [newSortOrder, setNewSortOrder] = useState('');
  const [newVotingOpen, setNewVotingOpen] = useState(true);
  const [newSetActive, setNewSetActive] = useState(false);
  const [creating, setCreating] = useState(false);

  // Edit Modal
  const [editing, setEditing] = useState<AdminSeasonEnriched | null>(null);
  const [editLabelAr, setEditLabelAr] = useState('');
  const [editLabelEn, setEditLabelEn] = useState('');
  const [editStatus, setEditStatus] = useState<SeasonLifecycleStatus>('upcoming');
  const [editSortOrder, setEditSortOrder] = useState('');
  const [editVotingOpen, setEditVotingOpen] = useState(true);
  const [editVotingStart, setEditVotingStart] = useState('');
  const [editVotingEnd, setEditVotingEnd] = useState('');
  const [editArchived, setEditArchived] = useState(false);
  const [editHidden, setEditHidden] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Calendar / Timeline View
  const [calendarSeasonKey, setCalendarSeasonKey] = useState(activeSeasonKey);
  const [calendarAnime, setCalendarAnime] = useState<AnimeItem[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);

  const canEdit = canEditContent(role);
  const canManage = canManageAdmin(role);

  const loadSeasons = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminSeasons(token);
      setSeasons(res.seasons);
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تحميل قائمة المواسم.');
    } finally {
      setLoading(false);
    }
  }, [token, onToast]);

  useEffect(() => {
    loadSeasons();
  }, [loadSeasons]);

  useEffect(() => {
    if (tab !== 'calendar') return;
    let cancelled = false;
    setCalendarLoading(true);
    fetchSeasonData(calendarSeasonKey, { includeHidden: true, token })
      .then((res) => {
        if (!cancelled) setCalendarAnime(res.items.filter((i) => !i.hidden));
      })
      .catch(() => {
        if (!cancelled) setCalendarAnime([]);
      })
      .finally(() => {
        if (!cancelled) setCalendarLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, calendarSeasonKey, token]);

  const openEditModal = (s: AdminSeasonEnriched) => {
    setModalError(null);
    setEditing(s);
    setEditLabelAr(s.labelAr);
    setEditLabelEn(s.labelEn);
    setEditStatus(s.status);
    setEditSortOrder(typeof s.sortOrder === 'number' ? String(s.sortOrder) : '');
    setEditVotingOpen(s.votingOpen);
    setEditVotingStart(toDatetimeLocalValue(s.votingStartAt));
    setEditVotingEnd(toDatetimeLocalValue(s.votingEndAt));
    setEditArchived(s.isArchived);
    setEditHidden(Boolean(s.isHidden));
  };

  const parseSortOrderInput = (raw: string): { valid: boolean; value: number | null } => {
    const trimmed = raw.trim();
    if (!trimmed) return { valid: true, value: null };
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 10000) {
      return { valid: false, value: null };
    }
    return { valid: true, value: parsed };
  };

  const handleQuickInit2027 = async (preset: (typeof PRESET_2027_SEASONS)[number]) => {
    if (!canManage) return;
    if (seasons.some((s) => s.seasonKey === preset.seasonKey)) return;
    setQuickCreatingKey(preset.seasonKey);
    try {
      await createAdminSeason(token, {
        seasonName: preset.seasonName,
        year: preset.year,
        labelAr: preset.labelAr,
        labelEn: preset.labelEn,
        status: 'upcoming',
        votingOpen: true,
        setAsActive: false,
        sortOrder: preset.sortOrder,
      });
      onToast('success', `تمت تهيئة موسم ${preset.labelAr} فارغًا بنجاح.`);
      await loadSeasons();
      onSeasonChanged();
    } catch (err) {
      onToast('error', (err as Error).message || `تعذر إنشاء موسم ${preset.labelAr}.`);
    } finally {
      setQuickCreatingKey(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setModalError(null);
    const yr = Number(newYear);
    if (!Number.isInteger(yr) || yr < 2020 || yr > 2040) {
      const msg = 'يرجى إدخال سنة صالحة بين 2020 و 2040.';
      setModalError(msg);
      onToast('error', msg);
      return;
    }
    const sortParsed = parseSortOrderInput(newSortOrder);
    if (!sortParsed.valid) {
      const msg = 'ترتيب العرض (sortOrder) يجب أن يكون رقمًا صحيحًا بين 0 و 10000.';
      setModalError(msg);
      onToast('error', msg);
      return;
    }
    setCreating(true);
    try {
      await createAdminSeason(token, {
        seasonName: newSeasonName,
        year: yr,
        labelAr: newLabelAr.trim() || undefined,
        labelEn: newLabelEn.trim() || undefined,
        status: newStatus,
        votingOpen: newVotingOpen,
        setAsActive: newSetActive,
        sortOrder: sortParsed.value,
      });
      onToast('success', 'تم إنشاء الموسم الجديد بنجاح.');
      setShowCreate(false);
      setNewLabelAr('');
      setNewLabelEn('');
      setNewSortOrder('');
      await loadSeasons();
      onSeasonChanged();
    } catch (err) {
      const msg = (err as Error).message || 'تعذر إنشاء الموسم.';
      setModalError(msg);
      onToast('error', msg);
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !canEdit) return;
    setModalError(null);
    if (!editLabelAr.trim() || !editLabelEn.trim()) {
      const msg = 'يرجى إدخال الاسم بالعربية والإنجليزية للموسم.';
      setModalError(msg);
      onToast('error', msg);
      return;
    }
    const sortParsed = parseSortOrderInput(editSortOrder);
    if (!sortParsed.valid) {
      const msg = 'ترتيب العرض (sortOrder) يجب أن يكون رقمًا صحيحًا بين 0 و 10000.';
      setModalError(msg);
      onToast('error', msg);
      return;
    }
    setSavingEdit(true);
    try {
      await updateAdminSeason(token, editing.seasonKey, {
        labelAr: editLabelAr.trim(),
        labelEn: editLabelEn.trim(),
        status: editStatus,
        votingOpen: editVotingOpen,
        votingStartAt: editVotingStart ? new Date(editVotingStart).toISOString() : null,
        votingEndAt: editVotingEnd ? new Date(editVotingEnd).toISOString() : null,
        isArchived: editArchived,
        isHidden: editHidden,
        sortOrder: sortParsed.value,
      });
      onToast('success', `تم تحديث بيانات موسم ${editLabelAr}.`);
      setEditing(null);
      await loadSeasons();
      onSeasonChanged();
    } catch (err) {
      const msg = (err as Error).message || 'تعذر حفظ تعديلات الموسم.';
      setModalError(msg);
      onToast('error', msg);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSetActive = async (s: AdminSeasonEnriched) => {
    if (!canManage) return;
    try {
      await updateAdminSeason(token, s.seasonKey, { setAsActive: true, status: 'active' });
      onToast('success', `تم تعيين ${s.labelAr} كموسم افتراضي حالي للموقع.`);
      await loadSeasons();
      onSeasonChanged();
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تفعيل الموسم.');
    }
  };

  const handleQuickToggleVoting = async (s: AdminSeasonEnriched) => {
    if (!canEdit) return;
    try {
      await updateAdminSeason(token, s.seasonKey, { votingOpen: !s.votingOpen });
      onToast(
        'success',
        !s.votingOpen
          ? `تم فتح التصويت لموسم ${s.labelAr}.`
          : `تم إغلاق التصويت لموسم ${s.labelAr}.`
      );
      await loadSeasons();
      onSeasonChanged();
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تغيير حالة التصويت.');
    }
  };

  const handleQuickArchive = async (s: AdminSeasonEnriched) => {
    if (!canManage) return;
    try {
      const nextArchived = !s.isArchived;
      await updateAdminSeason(token, s.seasonKey, {
        isArchived: nextArchived,
        status: nextArchived ? 'archived' : 'finished',
      });
      onToast('success', nextArchived ? `تمت أرشفة ${s.labelAr}.` : `تم إلغاء أرشفة ${s.labelAr}.`);
      await loadSeasons();
      onSeasonChanged();
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تغيير حالة الأرشفة.');
    }
  };

  const handleToggleHide = async (s: AdminSeasonEnriched, nextHidden: boolean) => {
    if (!canManage) return;
    setTogglingHideKey(s.seasonKey);
    try {
      await updateAdminSeason(token, s.seasonKey, {
        isHidden: nextHidden,
      });
      setConfirmHideSeason(null);
      onToast(
        'success',
        nextHidden
          ? `تم إخفاء موسم ${s.labelAr} عن الزوار دون المساس بالبيانات.`
          : `تم إظهار موسم ${s.labelAr} للزوار واستعادة وضعه السابق.`
      );
      await loadSeasons();
      onSeasonChanged();
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تحديث حالة إخفاء الموسم.');
    } finally {
      setTogglingHideKey(null);
    }
  };

  const filterCounts = useMemo(() => {
    let active = 0;
    let hidden = 0;
    let archived = 0;
    for (const s of seasons) {
      if (s.isArchived || s.status === 'archived') {
        archived++;
      } else if (s.isHidden) {
        hidden++;
      } else {
        active++;
      }
    }
    return {
      all: seasons.length,
      active,
      hidden,
      archived,
    };
  }, [seasons]);

  const filteredSeasons = useMemo(() => {
    return seasons.filter((s) => {
      const archived = s.isArchived || s.status === 'archived';
      if (statusFilter === 'archived') return archived;
      if (statusFilter === 'hidden') return !archived && Boolean(s.isHidden);
      if (statusFilter === 'active') return !archived && !s.isHidden;
      return true;
    });
  }, [seasons, statusFilter]);

  const groupedByWeekday = useMemo(() => {
    const map = new Map<WeekdayKey, AnimeItem[]>();
    for (const w of WEEKDAY_ORDER) {
      map.set(w.key, []);
    }
    for (const item of calendarAnime) {
      const key = map.has(item.weekday) ? item.weekday : 'tba';
      map.get(key)!.push(item);
    }
    return map;
  }, [calendarAnime]);

  const sortedPremiereTimeline = useMemo(() => {
    return [...calendarAnime]
      .filter((a) => a.startDate.year && a.startDate.month)
      .sort((a, b) => {
        const av = (a.startDate.year ?? 9999) * 10000 + (a.startDate.month ?? 99) * 100 + (a.startDate.day ?? 99);
        const bv = (b.startDate.year ?? 9999) * 10000 + (b.startDate.month ?? 99) * 100 + (b.startDate.day ?? 99);
        return av - bv;
      });
  }, [calendarAnime]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101318] dark:text-[#F5F5F5]">
            إدارة المواسم وجدول العرض
          </h2>
          <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            تحكم في المواسم النشطة والقادمة والمؤرشفة، ونوافذ التصويت، والجدول الزمني الأسبوعي.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex w-full sm:w-auto rounded-lg border border-[#101318]/12 bg-white p-1 dark:border-white/10 dark:bg-[#181B22]">
            <button
              type="button"
              onClick={() => setTab('list')}
              className={`min-h-[40px] sm:min-h-0 flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                tab === 'list'
                  ? 'bg-[#E60066] text-white'
                  : 'text-[#4B5563] dark:text-[#BEBBB5]'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              قائمة المواسم
            </button>
            <button
              type="button"
              onClick={() => setTab('calendar')}
              className={`min-h-[40px] sm:min-h-0 flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                tab === 'calendar'
                  ? 'bg-[#E60066] text-white'
                  : 'text-[#4B5563] dark:text-[#BEBBB5]'
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              الجدول الأسبوعي والتقويم
            </button>
          </div>

          {canManage && (
            <button
              type="button"
              onClick={() => {
                setModalError(null);
                setShowCreate(true);
              }}
              className="min-h-[42px] sm:min-h-0 w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-[#E60066] px-4 py-2 text-xs font-bold text-white hover:bg-[#FF1A75]"
            >
              <Plus className="h-4 w-4" />
              إنشاء موسم جديد
            </button>
          )}
        </div>
      </div>

      {tab === 'list' ? (
        loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-44 animate-pulse rounded-xl border border-[#101318]/10 bg-white dark:border-white/10 dark:bg-[#181B22]"
              />
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Quick 2027 Season Initialization Toolbar */}
            <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <h3 className="font-display text-xs font-bold text-[#101318] dark:text-[#F5F5F5]">
                  مواسم 2027 (تهيئة سريعة للمواسم المفقودة دون المساس بالموجود)
                </h3>
                <p className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                  إنشاء بيانات المواسم الأربعة بالاسم والترتيب فقط بدون أي أنميات وهمية.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {PRESET_2027_SEASONS.map((preset) => {
                  const exists = seasons.some((s) => s.seasonKey === preset.seasonKey);
                  if (exists) {
                    return (
                      <span
                        key={preset.seasonKey}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {preset.labelAr}
                      </span>
                    );
                  }
                  return (
                    <button
                      key={preset.seasonKey}
                      type="button"
                      disabled={!canManage || quickCreatingKey === preset.seasonKey}
                      onClick={() => handleQuickInit2027(preset)}
                      className="min-h-[38px] sm:min-h-0 inline-flex items-center gap-1 rounded-lg border border-[#E60066]/45 bg-[#E60066]/10 px-2.5 py-1.5 text-[11px] font-bold text-[#C80058] dark:text-[#FF4D94] hover:bg-[#E60066]/20 disabled:opacity-50"
                    >
                      <Plus className="h-3 w-3" />
                      {quickCreatingKey === preset.seasonKey
                        ? 'جارٍ التهيئة...'
                        : `تهيئة ${preset.labelAr}`}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Status Filter Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] px-3.5 sm:px-4 py-2.5">
              <span className="text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                تصفية حسب حالة الظهور:
              </span>
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {(
                  [
                    { key: 'all', label: 'الكل', count: filterCounts.all },
                    { key: 'active', label: 'النشطة', count: filterCounts.active },
                    { key: 'hidden', label: 'المخفية', count: filterCounts.hidden },
                    { key: 'archived', label: 'المؤرشفة', count: filterCounts.archived },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    data-testid={`season-filter-${item.key}`}
                    onClick={() => setStatusFilter(item.key)}
                    className={`min-h-[38px] sm:min-h-0 shrink-0 inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      statusFilter === item.key
                        ? 'border-[#E60066] bg-[#E60066] text-white'
                        : 'border-[#101318]/12 bg-[#F6F7F9] text-[#4B5563] hover:text-[#101318] dark:border-white/12 dark:bg-[#101318] dark:text-[#BEBBB5] dark:hover:text-[#F5F5F5]'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span className="font-mono-nums rounded-full bg-black/15 px-1.5 py-0.5 text-[10px]">
                      {item.count}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {filteredSeasons.length === 0 ? (
              <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-10 text-center text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                لا توجد مواسم ضمن هذا التصنيف حاليًا.
              </div>
            ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredSeasons.map((s) => {
              const isActiveDefault = s.seasonKey === activeSeasonKey;
              const isArchived = s.isArchived || s.status === 'archived';
              const isHidden = !isArchived && Boolean(s.isHidden);
              const publishedCount = s.publishedCount ?? s.animeCount;
              const hiddenCount = s.hiddenCount ?? 0;
              const deletedCount = s.deletedCount ?? 0;
              return (
                <div
                  key={s.seasonKey}
                  data-testid={`admin-season-card-${s.seasonKey}`}
                  className={`rounded-xl border bg-white dark:bg-[#181B22] p-5 flex flex-col justify-between gap-4 transition-colors ${
                    isHidden
                      ? 'border-amber-500/45 bg-amber-500/[0.03]'
                      : isActiveDefault
                        ? 'border-[#E60066]/60 ring-1 ring-[#E60066]/20'
                        : 'border-[#101318]/10 dark:border-white/[0.08]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-display text-base font-bold text-[#101318] dark:text-[#F5F5F5]">
                            {s.labelAr}
                          </h3>
                          <span
                            data-testid={`season-visibility-badge-${s.seasonKey}`}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                              isArchived
                                ? 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                : isHidden
                                  ? 'border-amber-500/45 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {isArchived ? (
                              <>
                                <Archive className="h-3 w-3" />
                                مؤرشف
                              </>
                            ) : isHidden ? (
                              <>
                                <EyeOff className="h-3 w-3" />
                                مخفي
                              </>
                            ) : (
                              <>
                                <Eye className="h-3 w-3" />
                                نشط
                              </>
                            )}
                          </span>
                          {isActiveDefault && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[#E60066] px-2 py-0.5 text-[10px] font-bold text-white">
                              <Sparkles className="h-3 w-3" />
                              الافتراضي حاليًا
                            </span>
                          )}
                          {typeof s.sortOrder === 'number' && (
                            <span className="font-mono-nums rounded-md border border-[#101318]/12 bg-[#F6F7F9] dark:border-white/12 dark:bg-[#101318] px-1.5 py-0.5 text-[10px] font-bold text-[#4B5563] dark:text-[#BEBBB5]">
                              ترتيب #{s.sortOrder}
                            </span>
                          )}
                        </div>
                        <p className="font-mono-nums text-xs text-[#4B5563] dark:text-[#BEBBB5]">
                          {s.labelEn} · {s.seasonKey}
                        </p>
                      </div>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                          LIFECYCLE_CLASSES[s.status]
                        }`}
                      >
                        {LIFECYCLE_LABELS[s.status]}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F6F7F9] dark:bg-[#101318] p-2.5 text-center">
                      <div>
                        <p className="text-[10px] text-[#4B5563] dark:text-[#BEBBB5]">الأنميات</p>
                        <p className="font-mono-nums text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                          {s.animeCount}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#4B5563] dark:text-[#BEBBB5]">المشاركون</p>
                        <p className="font-mono-nums text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                          {s.participantsCount}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#4B5563] dark:text-[#BEBBB5]">التصويتات</p>
                        <p className="font-mono-nums text-sm font-bold text-[#9A721E] dark:text-[#D4AF65]">
                          {s.votesCount}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                      <span className="rounded bg-emerald-500/10 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300 font-mono-nums">
                        منشور: {publishedCount}
                      </span>
                      <span className="rounded bg-amber-500/10 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-300 font-mono-nums">
                        مخفي: {hiddenCount}
                      </span>
                      {deletedCount > 0 && (
                        <span className="rounded bg-rose-500/10 px-2 py-0.5 font-semibold text-rose-700 dark:text-rose-300 font-mono-nums">
                          محذوف: {deletedCount}
                        </span>
                      )}
                      {!isCloudConnected && (
                        <span className="text-[10px] text-amber-700 dark:text-amber-300">
                          (عدّ المخفي/المحذوف السحابي يتطلب Google)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#101318]/8 dark:border-white/[0.08] pt-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openEditModal(s)}
                          className="min-h-[38px] sm:min-h-0 inline-flex items-center gap-1 rounded-md border border-[#101318]/15 dark:border-white/15 px-2.5 py-1 text-[11px] font-semibold text-[#101318] dark:text-[#F5F5F5] hover:border-[#E60066]"
                        >
                          <Edit3 className="h-3 w-3" />
                          تعديل
                        </button>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleQuickToggleVoting(s)}
                          className={`min-h-[38px] sm:min-h-0 inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                            s.votingOpen
                              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {s.votingOpen ? (
                            <>
                              <Unlock className="h-3 w-3" />
                              التصويت مفتوح
                            </>
                          ) : (
                            <>
                              <Lock className="h-3 w-3" />
                              التصويت مغلق
                            </>
                          )}
                        </button>
                      )}
                      {canManage && !isArchived && (
                        <button
                          type="button"
                          data-testid={`toggle-hide-season-${s.seasonKey}`}
                          disabled={togglingHideKey === s.seasonKey}
                          onClick={() =>
                            isHidden
                              ? void handleToggleHide(s, false)
                              : setConfirmHideSeason(s)
                          }
                          className={`min-h-[38px] sm:min-h-0 inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                            isHidden
                              ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                              : 'border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20'
                          }`}
                        >
                          {isHidden ? (
                            <>
                              <Eye className="h-3 w-3" />
                              إظهار الموسم
                            </>
                          ) : (
                            <>
                              <EyeOff className="h-3 w-3" />
                              إخفاء الموسم
                            </>
                          )}
                        </button>
                      )}
                      {canManage && !isActiveDefault && !isArchived && !isHidden && (
                        <button
                          type="button"
                          onClick={() => handleSetActive(s)}
                          className="min-h-[38px] sm:min-h-0 inline-flex items-center gap-1 rounded-md border border-[#D4AF65]/40 bg-[#D4AF65]/12 px-2.5 py-1 text-[11px] font-semibold text-[#9A721E] dark:text-[#D4AF65] hover:bg-[#D4AF65]/20"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          تفعيل كحالي
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onJumpToAnimeSeason(s.seasonKey)}
                        title="عرض أنميات هذا الموسم"
                        className="min-h-[38px] sm:min-h-0 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-[#E60066] hover:bg-[#E60066]/10"
                      >
                        <ExternalLink className="h-3 w-3" />
                        الأنميات
                      </button>
                      {canManage && !isActiveDefault && (
                        <button
                          type="button"
                          onClick={() => handleQuickArchive(s)}
                          title={s.isArchived ? 'إلغاء الأرشفة' : 'أرشفة الموسم'}
                          className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-md sm:p-1.5 text-[#4B5563] hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:text-[#F5F5F5]"
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            </div>
            )}
          </div>
        )
      ) : (
        /* Schedule Calendar & Release Timeline View */
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-4">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#E60066]" />
              <span className="text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                معاينة الجدول الأسبوعي وتواريخ الإصدار:
              </span>
            </div>
            <select
              value={calendarSeasonKey}
              onChange={(e) => setCalendarSeasonKey(e.target.value)}
              className="min-h-[42px] sm:min-h-0 w-full sm:w-auto rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5] outline-none focus:border-[#E60066]"
            >
              {seasons.map((s) => (
                <option key={s.seasonKey} value={s.seasonKey}>
                  {s.labelAr} ({s.animeCount})
                </option>
              ))}
            </select>
          </div>

          {calendarLoading ? (
            <div className="h-64 animate-pulse rounded-xl border border-[#101318]/10 bg-white dark:border-white/10 dark:bg-[#181B22]" />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {WEEKDAY_ORDER.map((day) => {
                  const dayItems = groupedByWeekday.get(day.key) ?? [];
                  return (
                    <div
                      key={day.key}
                      className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between border-b border-[#101318]/8 dark:border-white/[0.08] pb-2">
                        <span className="font-display text-xs font-bold text-[#101318] dark:text-[#F5F5F5]">
                          {day.label}
                        </span>
                        <span className="font-mono-nums rounded-md bg-[#E60066]/10 px-2 py-0.5 text-[11px] font-bold text-[#E60066]">
                          {dayItems.length}
                        </span>
                      </div>
                      {dayItems.length === 0 ? (
                        <p className="py-3 text-center text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                          لا توجد عروض
                        </p>
                      ) : (
                        <ul className="space-y-2 max-h-56 overflow-y-auto">
                          {dayItems.map((item) => (
                            <li
                              key={item.id}
                              className="flex items-center gap-2 rounded-lg bg-[#F6F7F9] dark:bg-[#101318] p-2"
                            >
                              {item.coverImage && (
                                <img
                                  src={item.coverImage}
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  className="h-9 w-7 shrink-0 rounded object-cover"
                                />
                              )}
                              <div className="min-w-0">
                                <p className="text-[11px] font-semibold text-[#101318] dark:text-[#F5F5F5] truncate">
                                  {getDisplayTitle(item).primary}
                                </p>
                                <p className="font-mono-nums text-[10px] text-[#4B5563] dark:text-[#BEBBB5]">
                                  {item.startDate.year
                                    ? `${item.startDate.year}/${item.startDate.month ?? '--'}/${item.startDate.day ?? '--'}`
                                    : 'موعد قادم'}
                                </p>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-5 space-y-3">
                <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                  الخط الزمني لتواريخ العرض ({sortedPremiereTimeline.length} عمل)
                </h3>
                <div className="flex flex-wrap gap-2 max-h-60 overflow-y-auto">
                  {sortedPremiereTimeline.map((item) => (
                    <div
                      key={item.id}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#101318]/10 bg-[#F6F7F9] dark:border-white/10 dark:bg-[#101318] px-3 py-1.5 text-xs"
                    >
                      <span className="font-mono-nums font-bold text-[#9A721E] dark:text-[#D4AF65]">
                        {item.startDate.year}-{String(item.startDate.month ?? 1).padStart(2, '0')}
                        {item.startDate.day ? `-${String(item.startDate.day).padStart(2, '0')}` : ''}
                      </span>
                      <span className="font-semibold text-[#101318] dark:text-[#F5F5F5]">
                        {getDisplayTitle(item).primary}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Create Season Modal */}
      {showCreate && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setShowCreate(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <form
            noValidate
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#181B22] p-4 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#101318]/10 dark:border-white/10 pb-3">
              <h3 className="font-display text-lg font-bold text-[#101318] dark:text-[#F5F5F5]">
                إنشاء موسم جديد
              </h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-lg"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4 text-[#4B5563] dark:text-[#BEBBB5]" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-500/45 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-200"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
                <span>{modalError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  الفصل
                </label>
                <select
                  value={newSeasonName}
                  onChange={(e) => setNewSeasonName(e.target.value as SeasonName)}
                  className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                >
                  {SEASON_NAMES.map((sn) => (
                    <option key={sn.value} value={sn.value}>
                      {sn.labelAr} ({sn.value})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  السنة
                </label>
                <input
                  type="number"
                  min={2020}
                  max={2040}
                  value={newYear}
                  onChange={(e) => setNewYear(Number(e.target.value))}
                  required
                  className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  الاسم بالعربية (اختياري)
                </label>
                <input
                  type="text"
                  value={newLabelAr}
                  onChange={(e) => setNewLabelAr(e.target.value)}
                  placeholder="مثال: ربيع 2028"
                  className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  الاسم بالإنجليزية (اختياري)
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={newLabelEn}
                  onChange={(e) => setNewLabelEn(e.target.value)}
                  placeholder="Spring 2028"
                  className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  حالة الموسم
                </label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as SeasonLifecycleStatus)}
                  className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                >
                  <option value="upcoming">قادم</option>
                  <option value="active">نشط حاليًا</option>
                  <option value="finished">منتهي</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  ترتيب العرض (اختياري)
                </label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  dir="ltr"
                  value={newSortOrder}
                  onChange={(e) => setNewSortOrder(e.target.value)}
                  placeholder="تلقائي"
                  className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-3 sm:gap-4 pt-1">
              <label className="inline-flex min-h-[40px] sm:min-h-0 cursor-pointer items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
                <input
                  type="checkbox"
                  checked={newVotingOpen}
                  onChange={(e) => setNewVotingOpen(e.target.checked)}
                  className="accent-[#E60066]"
                />
                فتح التصويت المجتمعي لهذا الموسم
              </label>
              <label className="inline-flex min-h-[40px] sm:min-h-0 cursor-pointer items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
                <input
                  type="checkbox"
                  checked={newSetActive}
                  onChange={(e) => setNewSetActive(e.target.checked)}
                  className="accent-[#E60066]"
                />
                تعيينه كموسم افتراضي للموقع
              </label>
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t border-[#101318]/10 dark:border-white/10">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="min-h-[42px] sm:min-h-0 rounded-lg border border-[#101318]/15 px-4 py-2 text-xs font-semibold text-[#4B5563] dark:border-white/15 dark:text-[#BEBBB5]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={creating}
                className="min-h-[42px] sm:min-h-0 rounded-lg bg-[#E60066] px-5 py-2 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60"
              >
                {creating ? 'جارٍ الإنشاء...' : 'إنشاء الموسم'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Season Modal */}
      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setEditing(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-4 backdrop-blur-sm"
        >
          <form
            noValidate
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#181B22] p-4 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#101318]/10 dark:border-white/10 pb-3">
              <h3 className="font-display text-lg font-bold text-[#101318] dark:text-[#F5F5F5]">
                تعديل موسم: {editing.seasonKey}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center rounded-lg"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4 text-[#4B5563] dark:text-[#BEBBB5]" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-500/45 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-200"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
                <span>{modalError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  الاسم بالعربية
                </label>
                <input
                  type="text"
                  required
                  value={editLabelAr}
                  onChange={(e) => setEditLabelAr(e.target.value)}
                  className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  الاسم بالإنجليزية
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={editLabelEn}
                  onChange={(e) => setEditLabelEn(e.target.value)}
                  className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  حالة الموسم
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as SeasonLifecycleStatus)}
                  className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                >
                  <option value="upcoming">قادم</option>
                  <option value="active">نشط حاليًا</option>
                  <option value="finished">منتهي</option>
                  <option value="archived">مؤرشف</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  ترتيب العرض (اختياري)
                </label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  dir="ltr"
                  value={editSortOrder}
                  onChange={(e) => setEditSortOrder(e.target.value)}
                  placeholder="تلقائي"
                  className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  بداية نافذة التصويت (اختياري)
                </label>
                <input
                  type="datetime-local"
                  dir="ltr"
                  value={editVotingStart}
                  onChange={(e) => setEditVotingStart(e.target.value)}
                  className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  نهاية نافذة التصويت (اختياري)
                </label>
                <input
                  type="datetime-local"
                  dir="ltr"
                  value={editVotingEnd}
                  onChange={(e) => setEditVotingEnd(e.target.value)}
                  className="min-h-[42px] sm:min-h-0 w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-3 sm:gap-4 pt-1">
              <label className="inline-flex min-h-[40px] sm:min-h-0 cursor-pointer items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
                <input
                  type="checkbox"
                  checked={editVotingOpen}
                  onChange={(e) => setEditVotingOpen(e.target.checked)}
                  className="accent-[#E60066]"
                />
                التصويت مفتوح للمجتمع
              </label>
              <label className="inline-flex min-h-[40px] sm:min-h-0 cursor-pointer items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
                <input
                  type="checkbox"
                  checked={editHidden}
                  onChange={(e) => setEditHidden(e.target.checked)}
                  className="accent-[#D4AF37]"
                />
                إخفاء الموسم عن الزوار (مخفي)
              </label>
              <label className="inline-flex min-h-[40px] sm:min-h-0 cursor-pointer items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
                <input
                  type="checkbox"
                  checked={editArchived}
                  onChange={(e) => setEditArchived(e.target.checked)}
                  className="accent-[#E60066]"
                />
                أرشفة الموسم
              </label>
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t border-[#101318]/10 dark:border-white/10">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[42px] sm:min-h-0 rounded-lg border border-[#101318]/15 px-4 py-2 text-xs font-semibold text-[#4B5563] dark:border-white/15 dark:text-[#BEBBB5]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="min-h-[42px] sm:min-h-0 rounded-lg bg-[#E60066] px-5 py-2 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60"
              >
                {savingEdit ? 'جارٍ الحفظ...' : 'حفظ التغييرات'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Hide Season Modal */}
      {confirmHideSeason && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmHideSeason(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-amber-500/35 bg-white dark:border-amber-500/35 dark:bg-[#181B22] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300">
                  <EyeOff className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-[#101318] dark:text-[#F5F5F5]">
                    تأكيد إخفاء الموسم عن الزوار
                  </h3>
                  <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
                    {confirmHideSeason.labelAr} ({confirmHideSeason.seasonKey})
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setConfirmHideSeason(null)}>
                <X className="h-4 w-4 text-[#4B5563] dark:text-[#BEBBB5]" />
              </button>
            </div>

            <div className="rounded-xl border border-amber-500/25 bg-amber-500/8 p-3.5 text-xs leading-relaxed text-[#374151] dark:text-[#D4D2CD] space-y-1.5">
              <p>
                سيختفي هذا الموسم وجميع أنمياته فورًا من واجهة الزوار، البحث، جدول العرض، التصويت العام، ونتائج SEO و Sitemap.
              </p>
              <p className="font-semibold text-[#101318] dark:text-[#F5F5F5]">
                لن يتم حذف أي أنميات أو بيانات أو أصوات مجتمعية، وسيظل الموسم ظاهرًا وقابلًا للتعديل بالكامل داخل لوحة الإدارة.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmHideSeason(null)}
                className="rounded-lg border border-[#101318]/15 px-4 py-2 text-xs font-semibold text-[#4B5563] dark:border-white/15 dark:text-[#BEBBB5]"
              >
                إلغاء
              </button>
              <button
                type="button"
                data-testid="confirm-hide-season-btn"
                disabled={togglingHideKey === confirmHideSeason.seasonKey}
                onClick={() => void handleToggleHide(confirmHideSeason, true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-500 disabled:opacity-60"
              >
                <EyeOff className="h-3.5 w-3.5" />
                {togglingHideKey === confirmHideSeason.seasonKey ? 'جارٍ الإخفاء...' : 'تأكيد إخفاء الموسم'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
