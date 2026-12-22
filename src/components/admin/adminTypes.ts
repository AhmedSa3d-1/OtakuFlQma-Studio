import type { AdminRole, ContentReviewStatus } from '../../types/anime';

export type AdminSectionId =
  | 'ai_home'
  | 'post_studio'
  | 'puzzle_studio'
  | 'ratings_studio'
  | 'overview'
  | 'anime'
  | 'seasons'
  | 'content'
  | 'review'
  | 'notifications'
  | 'users'
  | 'logs'
  | 'backup'
  | 'settings';

export const ROLE_LABELS_AR: Record<AdminRole, string> = {
  super_admin: 'مدير عام (Super Admin)',
  admin: 'مدير (Admin)',
  editor: 'محرر (Editor)',
  viewer: 'مشاهد (Viewer)',
};

export const REVIEW_STATUS_LABELS: Record<ContentReviewStatus, string> = {
  draft: 'مسودة',
  in_review: 'قيد المراجعة',
  published: 'منشور',
  needs_update: 'يحتاج إلى تحديث',
  archived: 'مؤرشف',
};

export const REVIEW_STATUS_BADGE_CLASSES: Record<ContentReviewStatus, string> = {
  draft: 'border-slate-400/40 bg-slate-500/15 text-slate-700 dark:text-slate-300',
  in_review: 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300',
  published: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  needs_update: 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300',
  archived: 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300',
};

export const PRODUCTION_STATUS_LABELS: Record<string, string> = {
  NOT_YET_RELEASED: 'قادم (لم يُعرض بعد)',
  RELEASING: 'يُعرض حاليًا',
  FINISHED: 'مكتمل',
  HIATUS: 'متوقف / مؤجل',
  CANCELLED: 'ملغى',
};

export const SOURCE_MATERIAL_LABELS: Record<string, string> = {
  MANGA: 'مانجا',
  LIGHT_NOVEL: 'رواية خفيفة',
  WEB_NOVEL: 'رواية ويب',
  VISUAL_NOVEL: 'رواية بصرية',
  VIDEO_GAME: 'لعبة فيديو',
  ORIGINAL: 'عمل أصلي',
  OTHER: 'مصدر آخر',
};

export function canEditContent(role: AdminRole): boolean {
  return role === 'super_admin' || role === 'admin' || role === 'editor';
}

export function canManageAdmin(role: AdminRole): boolean {
  return role === 'super_admin' || role === 'admin';
}

export function canRestoreBackup(role: AdminRole): boolean {
  return role === 'super_admin';
}

export function escapeCsvCell(value: unknown): string {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
