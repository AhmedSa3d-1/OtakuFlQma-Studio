import {
  AlertCircle,
  Edit3,
  Plus,
  Shield,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AdminRole, AdminUserProfile } from '../../types/anime';
import {
  createAdminUserApi,
  deleteAdminUserApi,
  fetchAdminUsers,
  isCloudOnlyToken,
  updateAdminUserApi,
} from '../../utils/api';
import { canManageAdmin, ROLE_LABELS_AR } from './adminTypes';

interface AdminUsersRolesProps {
  token: string;
  role: AdminRole;
  currentUsername: string;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const PERMISSION_MATRIX: Array<{
  capability: string;
  super_admin: string;
  admin: string;
  editor: string;
  viewer: string;
}> = [
  {
    capability: 'عرض الإحصائيات والأنميات والسجلات',
    super_admin: 'نعم',
    admin: 'نعم',
    editor: 'نعم',
    viewer: 'نعم',
  },
  {
    capability: 'إضافة وتعديل وحذف واستنساخ الأنمي',
    super_admin: 'نعم',
    admin: 'نعم',
    editor: 'نعم',
    viewer: 'لا',
  },
  {
    capability: 'تعديل صفحات الموقع والأسئلة والمواسم',
    super_admin: 'نعم',
    admin: 'نعم',
    editor: 'نعم',
    viewer: 'لا',
  },
  {
    capability: 'تفعيل المواسم، تصفير التصويت، الإعدادات',
    super_admin: 'نعم',
    admin: 'نعم',
    editor: 'لا',
    viewer: 'لا',
  },
  {
    capability: 'إدارة الفريق والصلاحيات',
    super_admin: 'الكل',
    admin: 'عدا Super Admin',
    editor: 'لا',
    viewer: 'لا',
  },
  {
    capability: 'استعادة النسخة الاحتياطية لقاعدة البيانات',
    super_admin: 'نعم',
    admin: 'لا',
    editor: 'لا',
    viewer: 'لا',
  },
];

export function AdminUsersRoles({
  token,
  role,
  currentUsername,
  onToast,
}: AdminUsersRolesProps) {
  const [users, setUsers] = useState<AdminUserProfile[]>([]);
  const [loading, setLoading] = useState(true);

  const [showCreate, setShowCreate] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newRole, setNewRole] = useState<AdminRole>('editor');
  const [newPasscode, setNewPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [editingUser, setEditingUser] = useState<AdminUserProfile | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editRole, setEditRole] = useState<AdminRole>('editor');
  const [editActive, setEditActive] = useState(true);
  const [editPasscode, setEditPasscode] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<AdminUserProfile | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const isCloudOnly = isCloudOnlyToken(token);
  const canManage = canManageAdmin(role) && !isCloudOnly;

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminUsers(token);
      setUsers(res.users);
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر تحميل حسابات الفريق.');
    } finally {
      setLoading(false);
    }
  }, [token, onToast]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setModalError(null);
    if (newUsername.trim().length < 3) {
      const msg = 'اسم المستخدم يجب أن يتكون من 3 أحرف على الأقل.';
      setModalError(msg);
      onToast('error', msg);
      return;
    }
    if (!newDisplayName.trim()) {
      const msg = 'يرجى إدخال الاسم المعروض.';
      setModalError(msg);
      onToast('error', msg);
      return;
    }
    if (newPasscode.length < 6) {
      const msg = 'رمز المرور يجب أن يتكون من 6 أحرف على الأقل.';
      setModalError(msg);
      onToast('error', msg);
      return;
    }
    setSubmitting(true);
    try {
      await createAdminUserApi(token, {
        username: newUsername.trim(),
        displayName: newDisplayName.trim() || newUsername.trim(),
        role: newRole,
        passcode: newPasscode,
      });
      onToast('success', `تم إنشاء حساب "${newUsername}" بنجاح.`);
      setShowCreate(false);
      setNewUsername('');
      setNewDisplayName('');
      setNewPasscode('');
      await loadUsers();
    } catch (err) {
      const msg = (err as Error).message || 'تعذر إنشاء المستخدم.';
      setModalError(msg);
      onToast('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (u: AdminUserProfile) => {
    setModalError(null);
    setEditingUser(u);
    setEditDisplayName(u.displayName);
    setEditRole(u.role);
    setEditActive(u.isActive);
    setEditPasscode('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser || !canManage) return;
    setModalError(null);
    if (!editDisplayName.trim()) {
      const msg = 'يرجى إدخال الاسم المعروض.';
      setModalError(msg);
      onToast('error', msg);
      return;
    }
    if (editPasscode.trim() && editPasscode.trim().length < 6) {
      const msg = 'رمز المرور الجديد يجب أن يتكون من 6 أحرف على الأقل.';
      setModalError(msg);
      onToast('error', msg);
      return;
    }
    setSubmitting(true);
    try {
      await updateAdminUserApi(token, editingUser.id, {
        displayName: editDisplayName.trim(),
        role: editRole,
        isActive: editActive,
        passcode: editPasscode.trim() || undefined,
      });
      onToast('success', `تم تحديث صلاحيات الحساب "${editingUser.username}".`);
      setEditingUser(null);
      await loadUsers();
    } catch (err) {
      const msg = (err as Error).message || 'تعذر تحديث الحساب.';
      setModalError(msg);
      onToast('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !canManage) return;
    setSubmitting(true);
    try {
      await deleteAdminUserApi(token, deleteTarget.id);
      onToast('success', `تم حذف الحساب "${deleteTarget.username}".`);
      setDeleteTarget(null);
      await loadUsers();
    } catch (err) {
      onToast('error', (err as Error).message || 'تعذر حذف الحساب.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-[#101318] dark:text-[#F5F5F5]">
            المستخدمون والصلاحيات (RBAC)
          </h2>
          <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            إدارة فريق العمل وتحديد الأدوار الوظيفية مع تحقق صارم على مستوى الخادم.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => {
              setModalError(null);
              setShowCreate(true);
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-[#E60066] px-4 py-2 text-xs font-bold text-white hover:bg-[#FF1A75]"
          >
            <Plus className="h-4 w-4" />
            إضافة عضو جديد
          </button>
        )}
      </div>

      {isCloudOnly && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <p className="leading-relaxed">
            أنت متصل حاليًا عبر حساب Google السحابي فقط. لإضافة أو تعديل حسابات الفريق المحلية في قاعدة
            البيانات، يرجى تسجيل الدخول أيضًا برمز الإدارة المحلي للخادم.
          </p>
        </div>
      )}

      {/* Team Users Table */}
      <div className="overflow-hidden rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22]">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            جارٍ تحميل الحسابات...
          </div>
        ) : users.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#4B5563] dark:text-[#BEBBB5]">
            {isCloudOnly
              ? 'إدارة الحسابات المحلية غير متاحة في وضع السحابة فقط.'
              : 'لا توجد حسابات مسجلة في قاعدة البيانات حتى الآن.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#F6F7F9] dark:bg-[#101318] text-[#4B5563] dark:text-[#BEBBB5]">
                <tr>
                  <th className="px-4 py-3 font-semibold">اسم المستخدم</th>
                  <th className="px-4 py-3 font-semibold">الاسم المعروض</th>
                  <th className="px-4 py-3 font-semibold">الدور</th>
                  <th className="px-4 py-3 font-semibold">الحالة</th>
                  <th className="px-4 py-3 font-semibold">آخر دخول</th>
                  {canManage && <th className="px-4 py-3 font-semibold">إجراءات</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#101318]/8 dark:divide-white/[0.06]">
                {users.map((u) => {
                  const lockedForAdmin = role !== 'super_admin' && u.role === 'super_admin';
                  return (
                    <tr key={u.id}>
                      <td className="px-4 py-3 font-mono-nums font-bold text-[#101318] dark:text-[#F5F5F5]">
                        {u.username}{' '}
                        {u.username === currentUsername && (
                          <span className="mr-1 rounded bg-[#E60066]/15 px-1.5 py-0.5 text-[10px] text-[#E60066]">
                            أنت
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[#101318] dark:text-[#F5F5F5]">
                        {u.displayName}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#D4AF65]/35 bg-[#D4AF65]/12 px-2 py-0.5 text-[11px] font-semibold text-[#9A721E] dark:text-[#D4AF65]">
                          <Shield className="h-3 w-3" />
                          {ROLE_LABELS_AR[u.role]}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {u.isActive ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                            <UserCheck className="h-3.5 w-3.5" />
                            نشط
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold">
                            <UserX className="h-3.5 w-3.5" />
                            معطل
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono-nums text-[#4B5563] dark:text-[#BEBBB5]">
                        {u.lastLoginAt
                          ? new Date(u.lastLoginAt).toLocaleString('ar-EG', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })
                          : 'لم يسجل بعد'}
                      </td>
                      {canManage && (
                        <td className="px-4 py-3">
                          {lockedForAdmin ? (
                            <span className="text-[11px] text-[#4B5563] dark:text-[#BEBBB5]">
                              محمي
                            </span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openEdit(u)}
                                className="rounded border border-[#101318]/15 dark:border-white/15 p-1.5 text-[#101318] dark:text-[#F5F5F5] hover:border-[#E60066]"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              {u.username !== currentUsername && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(u)}
                                  className="rounded border border-rose-500/35 p-1.5 text-rose-600 hover:bg-rose-500/10"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Role Permissions Matrix */}
      <div className="overflow-hidden rounded-xl border border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22]">
        <div className="border-b border-[#101318]/10 dark:border-white/10 px-5 py-3.5">
          <h3 className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
            مصفوفة الصلاحيات للأدوار الأربعة
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-[#F6F7F9] dark:bg-[#101318] text-[#4B5563] dark:text-[#BEBBB5]">
              <tr>
                <th className="px-4 py-3 font-semibold">الصلاحية / العملية</th>
                <th className="px-4 py-3 font-semibold">مدير عام</th>
                <th className="px-4 py-3 font-semibold">مدير</th>
                <th className="px-4 py-3 font-semibold">محرر</th>
                <th className="px-4 py-3 font-semibold">مشاهد</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#101318]/8 dark:divide-white/[0.06]">
              {PERMISSION_MATRIX.map((row) => (
                <tr key={row.capability}>
                  <td className="px-4 py-3 font-semibold text-[#101318] dark:text-[#F5F5F5]">
                    {row.capability}
                  </td>
                  <td className="px-4 py-3 text-emerald-600 dark:text-emerald-400 font-semibold">
                    {row.super_admin}
                  </td>
                  <td className="px-4 py-3 text-[#101318] dark:text-[#F5F5F5]">{row.admin}</td>
                  <td className="px-4 py-3 text-[#101318] dark:text-[#F5F5F5]">{row.editor}</td>
                  <td className="px-4 py-3 text-[#4B5563] dark:text-[#BEBBB5]">{row.viewer}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create User Modal */}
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
            className="w-full max-w-md rounded-2xl border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#181B22] p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#101318]/10 dark:border-white/10 pb-3">
              <h3 className="font-display text-base font-bold text-[#101318] dark:text-[#F5F5F5]">
                إضافة عضو جديد للفريق
              </h3>
              <button type="button" onClick={() => setShowCreate(false)}>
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
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                اسم المستخدم (أحرف وأرقام بالإنجليزية)
              </label>
              <input
                type="text"
                dir="ltr"
                required
                minLength={3}
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="editor_ali"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                الاسم المعروض
              </label>
              <input
                type="text"
                required
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="علي - محرر المحتوى"
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                الدور الوظيفي
              </label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as AdminRole)}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
              >
                {role === 'super_admin' && <option value="super_admin">مدير عام (Super Admin)</option>}
                <option value="admin">مدير (Admin)</option>
                <option value="editor">محرر (Editor)</option>
                <option value="viewer">مشاهد (Viewer)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                رمز المرور (6 أحرف على الأقل)
              </label>
              <input
                type="password"
                dir="ltr"
                required
                minLength={6}
                value={newPasscode}
                onChange={(e) => setNewPasscode(e.target.value)}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg border border-[#101318]/15 px-4 py-2 text-xs font-semibold text-[#4B5563] dark:border-white/15 dark:text-[#BEBBB5]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#E60066] px-4 py-2 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60"
              >
                {submitting ? 'جارٍ الإنشاء...' : 'إنشاء الحساب'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setEditingUser(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <form
            noValidate
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#181B22] p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#101318]/10 dark:border-white/10 pb-3">
              <h3 className="font-display text-base font-bold text-[#101318] dark:text-[#F5F5F5]">
                تعديل حساب: {editingUser.username}
              </h3>
              <button type="button" onClick={() => setEditingUser(null)}>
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
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                الاسم المعروض
              </label>
              <input
                type="text"
                required
                value={editDisplayName}
                onChange={(e) => setEditDisplayName(e.target.value)}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                الدور الوظيفي
              </label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as AdminRole)}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
              >
                {role === 'super_admin' && <option value="super_admin">مدير عام (Super Admin)</option>}
                <option value="admin">مدير (Admin)</option>
                <option value="editor">محرر (Editor)</option>
                <option value="viewer">مشاهد (Viewer)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                رمز مرور جديد (اتركه فارغًا للإبقاء على الحالي)
              </label>
              <input
                type="password"
                dir="ltr"
                minLength={6}
                value={editPasscode}
                onChange={(e) => setEditPasscode(e.target.value)}
                className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2 text-xs text-[#101318] dark:text-[#F5F5F5]"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#101318] dark:text-[#F5F5F5]">
              <input
                type="checkbox"
                checked={editActive}
                onChange={(e) => setEditActive(e.target.checked)}
                className="accent-[#E60066]"
              />
              الحساب نشط (مسموح بتسجيل الدخول)
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="rounded-lg border border-[#101318]/15 px-4 py-2 text-xs font-semibold text-[#4B5563] dark:border-white/15 dark:text-[#BEBBB5]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#E60066] px-4 py-2 text-xs font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60"
              >
                حفظ التعديلات
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirm */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setDeleteTarget(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-rose-500/40 bg-white dark:bg-[#181B22] p-6 space-y-4"
          >
            <h3 className="font-display text-base font-bold text-[#101318] dark:text-[#F5F5F5]">
              حذف الحساب "{deleteTarget.username}"؟
            </h3>
            <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
              سيتم إلغاء صلاحية الدخول لهذا الحساب فورًا.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-[#101318]/15 px-4 py-2 text-xs font-semibold text-[#4B5563] dark:border-white/15 dark:text-[#BEBBB5]"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={submitting}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
              >
                نعم، حذف الحساب
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
