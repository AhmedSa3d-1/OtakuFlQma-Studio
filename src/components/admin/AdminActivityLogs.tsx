import { ChevronLeft, ChevronRight, History, RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ActivityLogEntry } from '../../types/anime';
import { fetchActivityLogs } from '../../utils/api';

interface AdminActivityLogsProps {
  token: string;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const ACTION_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'كل العمليات' },
  { value: 'anime_create', label: 'إضافة أنمي' },
  { value: 'anime_update', label: 'تعديل أنمي' },
  { value: 'anime_delete', label: 'حذف أنمي' },
  { value: 'anime_clone', label: 'استنساخ أنمي' },
  { value: 'anime_bulk', label: 'تعديل جماعي' },
  { value: 'season_create', label: 'إنشاء موسم' },
  { value: 'season_update', label: 'تحديث موسم' },
  { value: 'voting_toggle', label: 'حالة التصويت' },
  { value: 'voting_reset', label: 'تصفير التصويت' },
  { value: 'content_update', label: 'تحديث المحتوى' },
  { value: 'settings_update', label: 'تحديث الإعدادات' },
  { value: 'user_manage', label: 'إدارة الفريق' },
  { value: 'import_data', label: 'استيراد بيانات' },
  { value: 'export_data', label: 'تصدير بيانات' },
  { value: 'backup_restore', label: 'استعادة نسخة' },
  { value: 'auth_login', label: 'تسجيل دخول' },
];

const ACTION_LABEL_MAP = new Map(ACTION_TYPE_OPTIONS.map((o) => [o.value, o.label]));

export function AdminActivityLogs({ token, onToast }: AdminActivityLogsProps) {
  const [items, setItems] = useState<ActivityLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [actionType, setActionType] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);

  const pageSize = 25;

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchActivityLogs(token, {
        actionType: actionType || undefined,
        search: search.trim() || undefined,
        limit: pageSize,
        offset: page * pageSize,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تحميل سجل النشاطات.');
    } finally {
      setLoading(false);
    }
  }, [token, actionType, search, page, onToast]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101318] dark:text-[#F5F5F5]">
            سجل النشاطات الإدارية (Audit Log)
          </h2>
          <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            تتبع دائم لكل التعديلات الإدارية وعمليات الاستيراد وإدارة المواسم والحسابات.
          </p>
        </div>

        <button
          type="button"
          onClick={loadLogs}
          className="inline-flex min-h-[42px] sm:min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#181B22] px-3.5 py-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5] whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          تحديث السجل
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4B5563] dark:text-[#BEBBB5]" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="بحث في ملخص العملية أو اسم المسؤول..."
            className="min-h-[42px] sm:min-h-[36px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] pr-9 pl-3 py-2 text-base sm:text-xs text-[#101318] dark:text-[#F5F5F5]"
          />
        </div>

        <select
          value={actionType}
          onChange={(e) => {
            setActionType(e.target.value);
            setPage(0);
          }}
          className="min-h-[42px] sm:min-h-[36px] rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
        >
          {ACTION_TYPE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <span className="font-mono-nums text-xs text-[#4B5563] dark:text-[#BEBBB5] tabular-nums">
          {total} سجل
        </span>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22]">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            جارٍ تحميل السجلات...
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <History className="mx-auto h-8 w-8 text-[#4B5563] dark:text-[#BEBBB5] opacity-50" />
            <p className="text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
              لا توجد سجلات مطابقة
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#F6F7F9] dark:bg-[#101318] text-[#4B5563] dark:text-[#BEBBB5]">
                <tr>
                  <th className="px-4 py-3 font-semibold">التاريخ والوقت</th>
                  <th className="px-4 py-3 font-semibold">المسؤول</th>
                  <th className="px-4 py-3 font-semibold">نوع العملية</th>
                  <th className="px-4 py-3 font-semibold">تفاصيل العملية</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#101318]/8 dark:divide-white/[0.06]">
                {items.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F6F7F9]/60 dark:hover:bg-white/[0.02]">
                    <td className="px-4 py-3 font-mono-nums whitespace-nowrap text-[#4B5563] dark:text-[#BEBBB5]">
                      {new Date(log.createdAt).toLocaleString('ar-EG', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="font-mono-nums font-bold text-[#101318] dark:text-[#F5F5F5]">
                        {log.actorUsername}
                      </span>{' '}
                      <span className="text-[10px] text-[#4B5563] dark:text-[#BEBBB5]">
                        ({log.actorRole})
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="rounded-md border border-[#D4AF65]/35 bg-[#D4AF65]/12 px-2 py-0.5 text-[11px] font-semibold text-[#9A721E] dark:text-[#D4AF65]">
                        {ACTION_LABEL_MAP.get(log.actionType) || log.actionType}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#101318] dark:text-[#F5F5F5]">
                      {log.summary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-[#101318]/10 dark:border-white/10 px-4 py-3 text-xs">
            <span className="font-mono-nums text-[#4B5563] dark:text-[#BEBBB5]">
              صفحة {page + 1} من {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="inline-flex min-h-[40px] sm:min-h-[34px] items-center gap-1 rounded-lg border border-[#101318]/15 dark:border-white/15 px-3 py-1.5 disabled:opacity-40 whitespace-nowrap"
              >
                <ChevronRight className="h-3.5 w-3.5" />
                السابق
              </button>
              <button
                type="button"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex min-h-[40px] sm:min-h-[34px] items-center gap-1 rounded-lg border border-[#101318]/15 dark:border-white/15 px-3 py-1.5 disabled:opacity-40 whitespace-nowrap"
              >
                التالي
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
