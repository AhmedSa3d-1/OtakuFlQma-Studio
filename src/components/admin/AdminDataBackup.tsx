import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  HardDrive,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AdminRole } from '../../types/anime';
import {
  applyImportDatabaseApi,
  exportFullDatabaseApi,
  fetchDatabaseStats,
  previewImportDatabaseApi,
  restoreDatabaseBackupApi,
} from '../../utils/api';
import type { SeasonOption } from '../../utils/season';
import { canEditContent, canManageAdmin, canRestoreBackup, downloadTextFile } from './adminTypes';

interface AdminDataBackupProps {
  token: string;
  role: AdminRole;
  seasons: SeasonOption[];
  activeSeasonKey: string;
  isCloudConnected?: boolean;
  onDataRestored: () => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const TABLE_LABELS_AR: Record<string, string> = {
  anime_records: 'سجلات الأنمي المخصصة والمعدلة',
  seasons_meta: 'بيانات المواسم وحالات التصويت',
  community_picks: 'اختيارات المجتمع المجهولة',
  admin_users: 'حسابات الفريق والصلاحيات',
  activity_logs: 'سجل النشاطات الإدارية',
  season_cache: 'ذاكرة تخزين المواسم',
};

export function AdminDataBackup({
  token,
  role,
  seasons,
  activeSeasonKey,
  isCloudConnected = true,
  onDataRestored,
  onToast,
}: AdminDataBackupProps) {
  const [stats, setStats] = useState<{
    dbFileSizeBytes: number;
    tables: Array<{ name: string; rows: number }>;
  } | null>(null);
  const [loadingStats, setLoadingStats] = useState(true);

  // Smart JSON Import
  const [importSeasonKey, setImportSeasonKey] = useState(activeSeasonKey);
  const [importText, setImportText] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(false);
  const [replaceSeasonData, setReplaceSeasonData] = useState(false);
  const [confirmReplaceOpen, setConfirmReplaceOpen] = useState(false);
  const [previewResult, setPreviewResult] = useState<{
    seasonKey: string;
    totalRows: number;
    validCount: number;
    duplicateCount: number;
    invalidCount: number;
    existingCount?: number;
    replaceSeasonData?: boolean;
    previewRows: Array<{
      index: number;
      title: string;
      status: 'new' | 'duplicate' | 'invalid';
      reason?: string;
    }>;
  } | null>(null);
  const [parsedImportItems, setParsedImportItems] = useState<unknown[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [applyingImport, setApplyingImport] = useState(false);

  // Full Backup / Restore
  const [exportingFull, setExportingFull] = useState(false);
  const [restoreSnapshot, setRestoreSnapshot] = useState<Record<string, unknown> | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const canEdit = canEditContent(role);
  const canManage = canManageAdmin(role);
  const canRestore = canRestoreBackup(role);

  const loadStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const res = await fetchDatabaseStats(token);
      setStats(res);
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تحميل إحصائيات قاعدة البيانات.');
    } finally {
      setLoadingStats(false);
    }
  }, [token, onToast]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const detectSeasonKeyFromItems = useCallback(
    (items: unknown[]): string | null => {
      for (const entry of items) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Record<string, unknown>;
        const rawKey =
          (typeof obj.seasonKey === 'string' && obj.seasonKey.trim()) ||
          (typeof obj.season_key === 'string' && obj.season_key.trim()) ||
          (typeof obj.season === 'string' && obj.seasonYear
            ? `${obj.season}_${obj.seasonYear}`
            : '');
        if (!rawKey) continue;
        const upper = rawKey.toUpperCase();
        if (seasons.some((s) => s.key === upper)) return upper;
      }
      return null;
    },
    [seasons]
  );

  const handleImportFileUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const text = reader.result;
        setImportText(text);
        setPreviewResult(null);
        try {
          const parsed = JSON.parse(text);
          const arr = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed?.items)
              ? parsed.items
              : Array.isArray(parsed?.animeRecords)
                ? parsed.animeRecords
                : null;
          if (arr) {
            const detected = detectSeasonKeyFromItems(arr);
            if (detected) setImportSeasonKey(detected);
          }
        } catch {
          // Will be validated cleanly when preview runs
        }
      }
    };
    reader.readAsText(file);
  };

  const handleRunPreview = async () => {
    if (!canEdit) return;
    try {
      const parsed = JSON.parse(importText);
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
          ? parsed.items
          : Array.isArray(parsed?.animeRecords)
            ? parsed.animeRecords
            : null;
      if (!arr) {
        onToast('error', 'يجب أن يحتوي ملف JSON على مصفوفة أنميات أو كائن يضم items.');
        return;
      }
      setParsedImportItems(arr);
      setPreviewing(true);
      const res = await previewImportDatabaseApi(
        token,
        importSeasonKey,
        arr,
        replaceSeasonData,
        skipDuplicates
      );
      setPreviewResult(res);
    } catch (err) {
      onToast('error', (err as Error).message || 'صيغة JSON غير صالحة.');
    } finally {
      setPreviewing(false);
    }
  };

  const handleApplyImport = async () => {
    if (!canEdit || parsedImportItems.length === 0) return;
    setApplyingImport(true);
    try {
      const res = await applyImportDatabaseApi(
        token,
        importSeasonKey,
        parsedImportItems,
        skipDuplicates,
        replaceSeasonData
      );
      if (replaceSeasonData) {
        onToast(
          'success',
          `تم استبدال بيانات الموسم بنجاح: تم حذف ${res.deletedCount ?? 0} عمل سابق واستيراد ${res.importedCount} عمل جديد.`
        );
      } else {
        onToast(
          'success',
          `تم استيراد ${res.importedCount} عمل بنجاح (تخطي ${res.skippedCount} عنصر).`
        );
      }
      setImportText('');
      setPreviewResult(null);
      setParsedImportItems([]);
      setConfirmReplaceOpen(false);
      await loadStats();
      onDataRestored();
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تنفيذ الاستيراد.');
    } finally {
      setApplyingImport(false);
    }
  };

  const handleDownloadFullBackup = async () => {
    if (!canManage) return;
    setExportingFull(true);
    try {
      const snapshot = await exportFullDatabaseApi(token);
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadTextFile(
        `otakuflqma-full-backup-${dateStr}.json`,
        JSON.stringify(snapshot, null, 2),
        'application/json'
      );
      onToast('success', 'تم تنزيل النسخة الاحتياطية الكاملة لقاعدة البيانات.');
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر إنشاء النسخة الاحتياطية.');
    } finally {
      setExportingFull(false);
    }
  };

  const handleBackupFileSelected = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const text = String(reader.result || '{}');
        const parsed = JSON.parse(text);
        const seasonArray = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === 'object' && Array.isArray(parsed.items) && !Array.isArray(parsed.animeRecords)
            ? parsed.items
            : null;

        if (seasonArray) {
          const detected = detectSeasonKeyFromItems(seasonArray) || importSeasonKey;
          setImportSeasonKey(detected);
          setImportText(text);
          setParsedImportItems(seasonArray);
          setReplaceSeasonData(false);
          setSkipDuplicates(false);
          setPreviewing(true);
          try {
            const res = await previewImportDatabaseApi(
              token,
              detected,
              seasonArray,
              false,
              false
            );
            setPreviewResult(res);
          } finally {
            setPreviewing(false);
          }
          onToast(
            'success',
            'تم التعرف على ملف قائمة أنميات موسمية وتحميله في «الاستيراد الذكي» مع تفعيل التحديث — اضغط «اعتماد وحفظ الاستيراد» للتطبيق.'
          );
          return;
        }

        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.animeRecords)) {
          onToast('error', 'ملف النسخة الاحتياطية غير صالح أو تالف.');
          return;
        }
        setRestoreSnapshot(parsed as Record<string, unknown>);
        setConfirmRestore(true);
      } catch {
        onToast('error', 'تعذر قراءة ملف JSON للنسخة الاحتياطية.');
      }
    };
    reader.readAsText(file);
  };

  const handleConfirmRestore = async () => {
    if (!restoreSnapshot || !canRestore) return;
    setRestoring(true);
    try {
      const res = await restoreDatabaseBackupApi(token, restoreSnapshot);
      onToast(
        'success',
        `تمت استعادة النسخة الاحتياطية (${res.restoredRecords} سجل أنمي و ${res.restoredSeasons} موسم).`
      );
      setConfirmRestore(false);
      setRestoreSnapshot(null);
      await loadStats();
      onDataRestored();
    } catch (err) {
      onToast('error', (err as Error).message || 'فشلت عملية الاستعادة.');
    } finally {
      setRestoring(false);
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101318] dark:text-[#F5F5F5]">
            البيانات والنسخ الاحتياطي والاستيراد الذكي
          </h2>
          <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            مراقبة حجم قاعدة بيانات SQLite، واستيراد ملفات JSON مع فحص التكرار قبل الحفظ، والنسخ الاحتياطي الكامل.
          </p>
        </div>

        <button
          type="button"
          onClick={loadStats}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#181B22] px-3.5 py-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          تحديث الإحصائيات
        </button>
      </div>

      {/* Database Stats */}
      <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-[#E60066]" />
            <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
              حالة قاعدة البيانات (SQLite)
            </h3>
          </div>
          {stats && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#F6F7F9] dark:bg-[#101318] px-3 py-1 font-mono-nums text-xs font-bold text-[#9A721E] dark:text-[#D4AF65]">
              <HardDrive className="h-3.5 w-3.5" />
              الحجم الفعلي: {formatBytes(stats.dbFileSizeBytes)}
            </span>
          )}
        </div>

        {loadingStats ? (
          <div className="h-24 animate-pulse rounded-lg bg-[#F6F7F9] dark:bg-[#101318]" />
        ) : stats ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {stats.tables.map((t) => (
              <div
                key={t.name}
                className="rounded-lg border border-[#101318]/8 bg-[#F6F7F9] dark:border-white/[0.06] dark:bg-[#101318] p-3"
              >
                <p className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5] line-clamp-1">
                  {TABLE_LABELS_AR[t.name] || t.name}
                </p>
                <p className="font-mono-nums text-lg font-bold text-[#101318] dark:text-[#F5F5F5] mt-1">
                  {t.rows.toLocaleString('en-US')}
                </p>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* Smart JSON Import */}
      <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileJson className="h-4 w-4 text-[#E60066]" />
            <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
              استيراد ذكي للأنميات (مع معاينة الأخطاء والتكرار قبل الحفظ)
            </h3>
          </div>

          <select
            value={importSeasonKey}
            onChange={(e) => {
              setImportSeasonKey(e.target.value);
              setPreviewResult(null);
            }}
            className="rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-1.5 text-xs text-[#101318] dark:text-[#F5F5F5]"
          >
            {seasons.map((s) => (
              <option key={s.key} value={s.key}>
                الموسم المستهدف: {s.labelAr}
              </option>
            ))}
          </select>
        </div>

        {!isCloudConnected && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <strong>تنبيه الوضع المحلي:</strong> الاستيراد حاليًا سيحفظ البيانات في SQLite المحلي فقط ولن ينعكس على سحابة Firestore للزوار حتى تربط حساب Google الإداري.
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3.5 py-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
            <Upload className="h-3.5 w-3.5" />
            رفع ملف JSON
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              disabled={!canEdit}
              onChange={(e) => handleImportFileUpload(e.target.files?.[0])}
            />
          </label>
          <span className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
            أو الصق مصفوفة JSON مباشرة (الحقول المدعومة: title / arabicTitle / titleEnglish / episodes / genres / studios / coverImage...)
          </span>
        </div>

        <textarea
          rows={5}
          dir="ltr"
          disabled={!canEdit}
          value={importText}
          onChange={(e) => {
            setImportText(e.target.value);
            setPreviewResult(null);
          }}
          placeholder='[{"arabicTitle": "أنمي تجريبي", "titleEnglish": "Sample Anime", "category": "new", "episodes": 12}]'
          className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] p-3 font-mono text-xs text-[#101318] dark:text-[#F5F5F5]"
        />

        {/* Import Mode: Merge vs Replace */}
        <div className="space-y-2 rounded-xl border border-[#101318]/10 bg-[#F6F7F9] dark:border-white/10 dark:bg-[#101318]/50 p-3.5">
          <div className="text-xs font-bold text-[#101318] dark:text-[#F5F5F5]">
            طريقة التعامل مع بيانات الموسم المستهدف ({seasons.find((s) => s.key === importSeasonKey)?.labelAr || importSeasonKey}):
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label
              className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-all ${
                !replaceSeasonData
                  ? 'border-emerald-500/60 bg-emerald-500/10 text-[#101318] dark:text-[#F5F5F5] ring-1 ring-emerald-500/30'
                  : 'border-[#101318]/10 bg-white dark:border-white/10 dark:bg-[#181B22] opacity-75 hover:opacity-100'
              }`}
            >
              <input
                type="radio"
                name="importMode"
                checked={!replaceSeasonData}
                onChange={() => {
                  setReplaceSeasonData(false);
                  setPreviewResult(null);
                }}
                className="mt-0.5 accent-emerald-600"
              />
              <div className="text-xs">
                <span className="font-bold block text-emerald-800 dark:text-emerald-300">
                  دمج وإضافة مع البيانات الحالية
                </span>
                <span className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5] block mt-0.5 leading-relaxed">
                  الاحتفاظ بالأعمال السابقة في الموسم وإضافة أو تحديث الأعمال المستوردة فقط.
                </span>
              </div>
            </label>

            <label
              className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-all ${
                replaceSeasonData
                  ? 'border-rose-500/70 bg-rose-500/10 text-[#101318] dark:text-[#F5F5F5] ring-1 ring-rose-500/40'
                  : 'border-[#101318]/10 bg-white dark:border-white/10 dark:bg-[#181B22] opacity-75 hover:opacity-100'
              }`}
            >
              <input
                type="radio"
                name="importMode"
                checked={replaceSeasonData}
                onChange={() => {
                  setReplaceSeasonData(true);
                  setPreviewResult(null);
                }}
                className="mt-0.5 accent-rose-600"
              />
              <div className="text-xs">
                <span className="font-bold text-rose-600 dark:text-rose-400 block">
                  استبدال بيانات الموسم بالكامل
                </span>
                <span className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5] block mt-0.5 leading-relaxed">
                  حذف كافة أعمال وتعديلات هذا الموسم نهائيًا وتعيين القائمة المستوردة كبيانات جديدة وحيدة.
                </span>
              </div>
            </label>
          </div>

          {!replaceSeasonData ? (
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5] pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={!skipDuplicates}
                onChange={(e) => {
                  setSkipDuplicates(!e.target.checked);
                  setPreviewResult(null);
                }}
                className="accent-[#E60066]"
              />
              تحديث بيانات الأعمال المطابقة والموجودة مسبقًا (مثل الاسم العربي والنبذة) عند الاستيراد
            </label>
          ) : (
            <div className="flex items-center gap-2 rounded-lg bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>
                تنبيه: سيتم مسح بيانات الموسم الحالية المخزنة محليًا وسحابيًا وتعيين الأنميات المستوردة كبديل كامل لها.
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          {canEdit && (
            <button
              type="button"
              disabled={!importText.trim() || previewing}
              onClick={handleRunPreview}
              className="rounded-lg bg-[#E60066] px-4 py-2 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-50"
            >
              {previewing ? 'جارٍ الفحص...' : 'فحص ومعاينة البيانات قبل الحفظ'}
            </button>
          )}
        </div>

        {previewResult && (
          <div className="space-y-3 rounded-xl border border-[#101318]/12 bg-[#F6F7F9] dark:border-white/10 dark:bg-[#101318] p-4">
            {previewResult.replaceSeasonData && (
              <div className="flex items-center gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/15 p-3 text-xs text-rose-800 dark:text-rose-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span>
                  <strong>وضع استبدال الموسم مفعل:</strong> سيتم مسح بيانات الموسم الحالية ({previewResult.existingCount ?? 0} عمل) واستبدالها بالكامل بـ {previewResult.validCount} عمل جديد صالح.
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-3 text-xs font-semibold">
                <span className="text-emerald-600 dark:text-emerald-400">
                  {previewResult.replaceSeasonData ? 'صالحة للاستبدال' : 'جديد وصالح'}: {previewResult.validCount}
                </span>
                <span className="text-amber-600 dark:text-amber-400">
                  {previewResult.replaceSeasonData ? 'مكرر بالملف' : 'مكرر'}: {previewResult.duplicateCount}
                </span>
                <span className="text-rose-600 dark:text-rose-400">
                  غير صالح: {previewResult.invalidCount}
                </span>
                {previewResult.existingCount !== undefined && (
                  <span className="text-[#4B5563] dark:text-[#BEBBB5]">
                    الموجود حاليًا بالموسم: {previewResult.existingCount}
                  </span>
                )}
              </div>

              {previewResult.validCount > 0 || (!skipDuplicates && previewResult.duplicateCount > 0) ? (
                <button
                  type="button"
                  disabled={applyingImport}
                  onClick={() => {
                    if (replaceSeasonData) {
                      setConfirmReplaceOpen(true);
                    } else {
                      handleApplyImport();
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold text-white disabled:opacity-60 ${
                    replaceSeasonData
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {applyingImport
                    ? 'جارٍ الحفظ...'
                    : replaceSeasonData
                      ? 'استبدال بيانات الموسم بالكامل الآن'
                      : 'اعتماد وحفظ الاستيراد في القاعدة'}
                </button>
              ) : null}
            </div>

            <div className="max-h-48 overflow-y-auto divide-y divide-[#101318]/8 dark:divide-white/[0.06] text-xs">
              {previewResult.previewRows.map((row) => (
                <div key={row.index} className="flex items-center justify-between py-2 gap-3">
                  <span className="font-semibold text-[#101318] dark:text-[#F5F5F5] truncate">
                    #{row.index} · {row.title}
                  </span>
                  <span
                    className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-bold ${
                      row.status === 'new'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : row.status === 'duplicate'
                          ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {row.status === 'new' ? 'صالح' : row.status === 'duplicate' ? 'مكرر' : 'خطأ'}
                    {row.reason ? ` - ${row.reason}` : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Full Backup & Restore */}
      <div className="rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] p-5 space-y-4">
        <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
          النسخ الاحتياطي الكامل والاستعادة الآمنة
        </h3>
        {!isCloudConnected && (
          <p className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
            استعادة النسخ بدون تسجيل الدخول عبر Google ستحدّث SQLite المحلي فقط دون تحديث بيانات الموقع العامة في Firestore.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {canManage && (
            <button
              type="button"
              onClick={handleDownloadFullBackup}
              disabled={exportingFull}
              className="inline-flex items-center gap-2 rounded-lg bg-[#E60066] px-4 py-2 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60"
            >
              <Download className="h-4 w-4" />
              {exportingFull ? 'جارٍ التجهيز...' : 'تحميل نسخة احتياطية كاملة (JSON)'}
            </button>
          )}

          {canRestore && (
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20">
              <Upload className="h-4 w-4" />
              استعادة نسخة احتياطية (Super Admin)
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => handleBackupFileSelected(e.target.files?.[0])}
              />
            </label>
          )}
        </div>
      </div>

      {/* Confirm Restore Dialog */}
      {confirmRestore && restoreSnapshot && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmRestore(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-white dark:bg-[#181B22] p-6 space-y-4"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/15 text-rose-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-[#101318] dark:text-[#F5F5F5]">
                  تأكيد استعادة النسخة الاحتياطية
                </h3>
                <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
                  تحتوي النسخة على {(restoreSnapshot.animeRecords as unknown[])?.length ?? 0} سجل أنمي.
                </p>
              </div>
            </div>
            <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5] leading-relaxed">
              سيتم تحديث السجلات والمواسم والمحتوى في قاعدة البيانات وفق ملف النسخة المختار. تأكد من موثوقية الملف قبل المتابعة.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRestore(false)}
                className="rounded-lg border border-[#101318]/15 px-4 py-2 text-xs font-semibold text-[#4B5563] dark:border-white/15 dark:text-[#BEBBB5]"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                disabled={restoring}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {restoring ? 'جارٍ الاستعادة...' : 'تأكيد الاستعادة'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Replace Season Data Dialog */}
      {confirmReplaceOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmReplaceOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-white dark:bg-[#181B22] p-6 space-y-4"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-[#101318] dark:text-[#F5F5F5]">
                  تأكيد استبدال بيانات الموسم بالكامل
                </h3>
                <p className="text-xs text-rose-600 dark:text-rose-400 font-semibold">
                  موسم: {seasons.find((s) => s.key === importSeasonKey)?.labelAr || importSeasonKey}
                </p>
              </div>
            </div>

            <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5] leading-relaxed">
              تحذير حاسم: هذا الإجراء سيقوم بحذف كافة أعمال الأنمي والتعديلات السابقة المخزنة لموسم{' '}
              <strong className="text-rose-600 dark:text-rose-400">
                {seasons.find((s) => s.key === importSeasonKey)?.labelAr || importSeasonKey}
              </strong>{' '}
              نهائيًا من القاعدة، واستبدالها بعدد{' '}
              <strong className="text-[#101318] dark:text-[#F5F5F5]">
                {previewResult?.validCount ?? parsedImportItems.length}
              </strong>{' '}
              عمل جديد من ملف الاستيراد.
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmReplaceOpen(false)}
                className="rounded-lg border border-[#101318]/15 px-4 py-2 text-xs font-semibold text-[#4B5563] dark:border-white/15 dark:text-[#BEBBB5]"
              >
                إلغاء التراجع
              </button>
              <button
                type="button"
                onClick={handleApplyImport}
                disabled={applyingImport}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {applyingImport ? 'جارٍ الاستبدال والتنفيذ...' : 'نعم، استبدل بيانات الموسم بالكامل'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
