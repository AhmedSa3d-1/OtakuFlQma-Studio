import {
  Archive,
  Bell,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  Info,
  ShieldAlert,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AdminNotificationItem } from '../../types/anime';
import {
  fetchAdminNotifications,
  updateNotificationsState,
} from '../../utils/api';
import type { AdminSectionId } from './adminTypes';

interface AdminNotificationsProps {
  token: string;
  onUnreadCountChange: (count: number) => void;
  onNavigateTarget: (section: AdminSectionId, seasonKey?: string, animeId?: number) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

export function AdminNotifications({
  token,
  onUnreadCountChange,
  onNavigateTarget,
  onToast,
}: AdminNotificationsProps) {
  const [items, setItems] = useState<AdminNotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'active' | 'unread' | 'archived'>('active');

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminNotifications(token);
      setItems(res.items);
      onUnreadCountChange(res.unreadCount);
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تحميل الإشعارات.');
    } finally {
      setLoading(false);
    }
  }, [token, onUnreadCountChange, onToast]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const filteredItems = useMemo(() => {
    if (filter === 'unread') return items.filter((i) => i.state === 'unread');
    if (filter === 'archived') return items.filter((i) => i.state === 'archived');
    return items.filter((i) => i.state !== 'archived');
  }, [items, filter]);

  const handleStateUpdate = async (keys: string[], state: 'read' | 'archived') => {
    if (keys.length === 0) return;
    try {
      const res = await updateNotificationsState(token, keys, state);
      setItems(res.items);
      onUnreadCountChange(res.unreadCount);
      onToast('success', state === 'read' ? 'تم التعليم كمقروء.' : 'تمت أرشفة الإشعار.');
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تحديث حالة الإشعار.');
    }
  };

  const unreadKeys = items.filter((i) => i.state === 'unread').map((i) => i.key);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101318] dark:text-[#F5F5F5]">
            مركز الإشعارات والتنبيهات
          </h2>
          <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            تنبيهات الأنميات التي تحتاج مراجعة، والمواسم القريبة، وتنبيهات جودة البيانات.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {unreadKeys.length > 0 && (
            <button
              type="button"
              onClick={() => handleStateUpdate(unreadKeys, 'read')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#181B22] px-3.5 py-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5] hover:border-[#E60066]"
            >
              <CheckCheck className="h-4 w-4 text-emerald-500" />
              تعليم الكل كمقروء ({unreadKeys.length})
            </button>
          )}
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            {
              id: 'active',
              label: `النشطة (${items.filter((i) => i.state !== 'archived').length})`,
            },
            {
              id: 'unread',
              label: `غير مقروء (${unreadKeys.length})`,
            },
            {
              id: 'archived',
              label: `المؤرشفة (${items.filter((i) => i.state === 'archived').length})`,
            },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilter(t.id)}
            className={`min-h-[40px] sm:min-h-[34px] rounded-lg border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
              filter === t.id
                ? 'border-[#E60066] bg-[#E60066]/10 text-[#C80058] dark:text-[#FF4D94]'
                : 'border-[#101318]/12 bg-white text-[#4B5563] dark:border-white/10 dark:bg-[#181B22] dark:text-[#BEBBB5]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* List */}
      <div className="overflow-hidden rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22]">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            جارٍ تحميل الإشعارات...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Bell className="mx-auto h-8 w-8 text-[#4B5563] dark:text-[#BEBBB5] opacity-50" />
            <p className="text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
              لا توجد إشعارات في هذا العرض
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#101318]/8 dark:divide-white/[0.06]">
            {filteredItems.map((n) => (
              <div
                key={n.key}
                className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between ${
                  n.state === 'unread' ? 'bg-[#E60066]/[0.03]' : ''
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      n.severity === 'critical'
                        ? 'bg-rose-500/15 text-rose-600'
                        : n.severity === 'warning'
                          ? 'bg-amber-500/15 text-amber-600'
                          : 'bg-sky-500/15 text-sky-600'
                    }`}
                  >
                    {n.severity === 'info' ? (
                      <Info className="h-4 w-4" />
                    ) : (
                      <ShieldAlert className="h-4 w-4" />
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                        {n.title}
                      </p>
                      {n.state === 'unread' && (
                        <span className="text-[10px] font-extrabold text-[#E60066]">جديد</span>
                      )}
                    </div>
                    <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">{n.message}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {n.animeId && n.seasonKey ? (
                    <button
                      type="button"
                      onClick={() => onNavigateTarget('anime', n.seasonKey, n.animeId)}
                      className="inline-flex min-h-[40px] sm:min-h-[34px] items-center gap-1 rounded-lg border border-[#101318]/15 dark:border-white/15 px-3 py-1.5 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5] hover:border-[#E60066] whitespace-nowrap"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      معالجة الأنمي
                    </button>
                  ) : n.type === 'data_quality' ? (
                    <button
                      type="button"
                      onClick={() => onNavigateTarget('review')}
                      className="inline-flex min-h-[40px] sm:min-h-[34px] items-center gap-1 rounded-lg border border-[#101318]/15 dark:border-white/15 px-3 py-1.5 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5] whitespace-nowrap"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      فتح الفحص
                    </button>
                  ) : null}

                  {n.state === 'unread' && (
                    <button
                      type="button"
                      onClick={() => handleStateUpdate([n.key], 'read')}
                      title="تعليم كمقروء"
                      aria-label="تعليم كمقروء"
                      className="inline-flex min-h-[40px] min-w-[40px] sm:min-h-[34px] sm:min-w-[34px] items-center justify-center rounded-lg border border-[#101318]/15 dark:border-white/15 p-1.5 text-emerald-600 hover:bg-emerald-500/10"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                    </button>
                  )}
                  {n.state !== 'archived' && (
                    <button
                      type="button"
                      onClick={() => handleStateUpdate([n.key], 'archived')}
                      title="أرشفة"
                      aria-label="أرشفة"
                      className="inline-flex min-h-[40px] min-w-[40px] sm:min-h-[34px] sm:min-w-[34px] items-center justify-center rounded-lg border border-[#101318]/15 dark:border-white/15 p-1.5 text-[#4B5563] dark:text-[#BEBBB5] hover:text-[#101318] dark:hover:text-white"
                    >
                      <Archive className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
