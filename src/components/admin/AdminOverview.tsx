import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Film,
  Image as ImageIcon,
  Layers,
  Puzzle,
  Sparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AdminOverviewAnalytics } from '../../types/anime';
import { fetchAdminOverview } from '../../utils/api';
import { getDisplayTitle } from '../../utils/animeFilter';
import type { AdminSectionId } from './adminTypes';

interface AdminOverviewProps {
  token: string;
  onNavigateSection: (section: AdminSectionId) => void;
}

function SvgProgressBar({ pct, fill }: { pct: number; fill: string }) {
  const safePct = Math.max(0, Math.min(100, pct));
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EFF1F5] dark:bg-[#101318]">
      <svg
        viewBox="0 0 100 6"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="block h-full w-full"
      >
        {safePct > 0 && (
          <rect x="0" y="0" width={safePct} height="6" rx="3" fill={fill} />
        )}
      </svg>
    </div>
  );
}

export function AdminOverview({ token, onNavigateSection }: AdminOverviewProps) {
  const [timeframe, setTimeframe] = useState<'7d' | '30d' | '90d' | 'all'>('30d');
  const [data, setData] = useState<AdminOverviewAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchAdminOverview(token, timeframe)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, timeframe]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 animate-pulse rounded-xl border border-[#101318]/10 bg-white dark:border-white/10 dark:bg-[#181B22]"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="h-72 animate-pulse rounded-xl border border-[#101318]/10 bg-white dark:border-white/10 dark:bg-[#181B22]" />
          <div className="h-72 animate-pulse rounded-xl border border-[#101318]/10 bg-white dark:border-white/10 dark:bg-[#181B22]" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-[#E60066]/40 bg-white dark:bg-[#181B22] p-6 text-center text-sm text-[#C80058] dark:text-[#FF4D94]">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const kpiCards = [
    {
      label: 'إجمالي الأنميات',
      value: data.kpis.totalAnime,
      icon: Film,
      accent: 'text-[#E60066] bg-[#E60066]/12',
    },
    {
      label: 'الموسم الحالي',
      value: data.kpis.currentSeasonAnime,
      icon: Sparkles,
      accent: 'text-[#9A721E] dark:text-[#D4AF65] bg-[#D4AF65]/15',
    },
    {
      label: 'أنميات قادمة',
      value: data.kpis.upcomingAnime,
      icon: Clock,
      accent: 'text-sky-600 dark:text-sky-400 bg-sky-500/12',
    },
    {
      label: 'أنميات مكتملة',
      value: data.kpis.completedAnime,
      icon: CheckCircle2,
      accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/12',
    },
    {
      label: 'مؤجلة أو ملغاة',
      value: data.kpis.postponedOrCancelledAnime,
      icon: AlertTriangle,
      accent: 'text-amber-600 dark:text-amber-400 bg-amber-500/12',
    },
    {
      label: 'المواسم المتاحة',
      value: data.charts.seasonComparison.length,
      icon: Layers,
      accent: 'text-[#E60066] bg-[#E60066]/12',
    },
  ];

  const maxCategory = Math.max(1, ...data.charts.categoryDistribution.map((c) => c.count));
  const maxStatus = Math.max(1, ...data.charts.statusDistribution.map((s) => s.count));
  const maxSeasonVal = Math.max(
    1,
    ...data.charts.seasonComparison.map((s) => s.animeCount)
  );

  return (
    <div className="space-y-6">
      {/* Header + Timeframe Filter */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101318] dark:text-[#F5F5F5]">
            نظرة عامة على استوديو OtakuFlQma
          </h2>
          <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            إحصائيات حية ومباشرة لقاعدة بيانات المواسم وتوزيع الأنميات الجاهزة للنشر.
          </p>
        </div>

        <div className="inline-flex items-center rounded-lg border border-[#101318]/12 bg-white p-1 dark:border-white/10 dark:bg-[#181B22]">
          {(
            [
              { id: '7d', label: '7 أيام' },
              { id: '30d', label: '30 يومًا' },
              { id: '90d', label: '90 يومًا' },
              { id: 'all', label: 'الكل' },
            ] as const
          ).map((tf) => (
            <button
              key={tf.id}
              type="button"
              onClick={() => setTimeframe(tf.id)}
              className={`min-h-[40px] sm:min-h-[34px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                timeframe === tf.id
                  ? 'bg-[#E60066] text-white'
                  : 'text-[#4B5563] hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:text-[#F5F5F5]'
              }`}
            >
              {tf.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-3 xl:grid-cols-6">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#4B5563] dark:text-[#BEBBB5] truncate">
                  {card.label}
                </span>
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${card.accent}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="font-mono-nums text-2xl font-bold text-[#101318] dark:text-[#F5F5F5] tabular-nums">
                {card.value.toLocaleString('en-US')}
              </p>
            </div>
          );
        })}
      </div>

      {/* Interactive Analytics Charts Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Chart 1: Season Comparison & Database Growth */}
        <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#E60066]" />
              <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                نمو قاعدة البيانات ومقارنة المواسم
              </h3>
            </div>
            <span className="text-[11px] font-semibold text-[#9A721E] dark:text-[#D4AF65]">
              أعمال الأنمي المسجلة
            </span>
          </div>

          {data.charts.seasonComparison.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#4B5563] dark:text-[#BEBBB5]">
              لا توجد بيانات مواسم محملة بعد.
            </p>
          ) : (
            <div className="space-y-3">
              {data.charts.seasonComparison.map((row) => (
                <div key={row.seasonKey} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#101318] dark:text-[#F5F5F5]">
                      {row.label}
                    </span>
                    <span className="font-mono-nums text-[#4B5563] dark:text-[#BEBBB5] tabular-nums">
                      {row.animeCount} عمل
                    </span>
                  </div>
                  <SvgProgressBar
                    pct={Math.max(4, Math.round((row.animeCount / maxSeasonVal) * 100))}
                    fill="var(--theme-primary)"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Studio Quick Launch Card */}
        <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
              اختصارات استوديو التصميم
            </h3>
            <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
              انتقل مباشرة لتصميم بوستات المواسم أو ألغاز التفاعل بمقاسات 4:5 و9:16 و1:1.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => onNavigateSection('post_studio')}
              className="flex flex-col items-start gap-2 rounded-xl border border-[#E60066]/30 bg-[#E60066]/[0.06] p-4 text-right transition-colors hover:border-[#E60066] hover:bg-[#E60066]/12"
            >
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#E60066] text-white">
                <ImageIcon className="h-4 w-4" />
              </span>
              <span className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                صانع بوستات الأنمي
              </span>
              <span className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                تسليط ضوء، تصنيفات، شبكات، مقارنات وجدول البث
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection('puzzle_studio')}
              className="flex flex-col items-start gap-2 rounded-xl border border-[#9A721E]/35 bg-[#D4AF65]/[0.08] p-4 text-right transition-colors hover:border-[#D4AF65] hover:bg-[#D4AF65]/15"
            >
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#D4AF37] text-[#101318]">
                <Puzzle className="h-4 w-4" />
              </span>
              <span className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                صانع الألغاز والألعاب
              </span>
              <span className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                تخمين البوستر، التلميحات، المختلف، بنجو 3×3 مع الإجابة
              </span>
            </button>
          </div>
        </div>

        {/* Chart 3: Distribution by Category */}
        <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-5 space-y-4">
          <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
            توزيع الأنميات حسب نوع العمل
          </h3>
          <div className="space-y-3">
            {data.charts.categoryDistribution.map((cat) => (
              <div key={cat.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#101318] dark:text-[#F5F5F5] font-medium">
                    {cat.label}
                  </span>
                  <span className="font-mono-nums text-[#4B5563] dark:text-[#BEBBB5] tabular-nums">
                    {cat.count}
                  </span>
                </div>
                <SvgProgressBar
                  pct={Math.max(4, Math.round((cat.count / maxCategory) * 100))}
                  fill="var(--theme-primary)"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Chart 4: Distribution by Production Status */}
        <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-5 space-y-4">
          <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
            توزيع الأنميات حسب حالة الإنتاج والعرض
          </h3>
          <div className="space-y-3">
            {data.charts.statusDistribution.map((st) => (
              <div key={st.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#101318] dark:text-[#F5F5F5] font-medium">
                    {st.label}
                  </span>
                  <span className="font-mono-nums text-[#4B5563] dark:text-[#BEBBB5] tabular-nums">
                    {st.count}
                  </span>
                </div>
                <SvgProgressBar
                  pct={Math.max(4, Math.round((st.count / maxStatus) * 100))}
                  fill="var(--theme-secondary)"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom 2 Ledgers */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">

        <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
              الأعلى اهتمامًا وشعبية
            </h3>
            <button
              type="button"
              onClick={() => onNavigateSection('anime')}
              className="text-xs font-semibold text-[#9A721E] dark:text-[#D4AF65] hover:underline"
            >
              إدارة الأنميات
            </button>
          </div>
          <div className="divide-y divide-[#101318]/8 dark:divide-white/[0.07]">
            {data.mostPopularAnime.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-9 w-7 shrink-0 overflow-hidden rounded bg-[#EFF1F5] dark:bg-[#101318]">
                    {item.coverImage && (
                      <img
                        src={item.coverImage}
                        alt={getDisplayTitle(item).primary}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover object-top"
                      />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#101318] dark:text-[#F5F5F5] truncate">
                      {getDisplayTitle(item).primary}
                    </p>
                    <p className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5] truncate">
                      {item.studios[0] || item.format || 'TV'}
                    </p>
                  </div>
                </div>
                <span className="font-mono-nums text-xs text-[#9A721E] dark:text-[#D4AF65] shrink-0 tabular-nums">
                  {item.popularity.toLocaleString('en-US')}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#E60066]" />
              <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                أحدث التعديلات الإدارية
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('logs')}
              className="text-xs font-semibold text-[#9A721E] dark:text-[#D4AF65] hover:underline"
            >
              سجل النشاطات
            </button>
          </div>
          {data.latestEdits.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#4B5563] dark:text-[#BEBBB5]">
              لم تُسجل تعديلات إدارية بعد.
            </p>
          ) : (
            <div className="divide-y divide-[#101318]/8 dark:divide-white/[0.07]">
              {data.latestEdits.slice(0, 6).map((log) => (
                <div key={log.id} className="py-2.5 space-y-0.5">
                  <p className="text-xs font-medium text-[#101318] dark:text-[#F5F5F5] line-clamp-1">
                    {log.summary}
                  </p>
                  <p className="font-mono-nums text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                    {log.actorUsername} ·{' '}
                    {new Date(log.createdAt).toLocaleString('ar-EG', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
