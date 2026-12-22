import {
  Activity,
  AlertCircle,
  Bell,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  Cloud,
  Database,
  Film,
  Home,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  Puzzle,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Shield,
  Star,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFirebaseAuth } from '../firebase/FirebaseProvider';
import { isFirebaseAdminSignedIn } from '../firebase/firestoreStore';
import type {
  AdminSessionUser,
  AdminSettings,
  SiteConfigSettings,
} from '../types/anime';
import {
  FIREBASE_CLOUD_TOKEN,
  LOCAL_STUDIO_TOKEN,
  claimAdminPasscode,
  fetchAdminAuthStatus,
  fetchAdminNotifications,
  fetchAdminSeasons,
  fetchGlobalAdminSearch,
  isLocalStudioToken,
  loginAdminPasscode,
  syncLocalDatabaseToFirestore,
  type GlobalSearchResponse,
} from '../utils/api';
import {
  hasLocalStudioPasscodeConfigured,
  isLocalStudioSessionActive,
  resetLocalStudioPasscode,
  setLocalStudioSessionActive,
  setupLocalStudioPasscode,
  verifyLocalStudioPasscode,
} from '../utils/localStudioPasscode';
import { sortSeasonOptions, type SeasonOption } from '../utils/season';
import {
  DEFAULT_SITE_COLOR_THEME,
  SITE_COLOR_THEME_EVENT,
  type SiteColorThemeId,
} from '../utils/siteThemes';
import {
  loadColorThemePreference,
  loadThemePreference,
  saveColorThemePreference,
  saveThemePreference,
  type ThemeMode,
} from '../utils/storage';
import { AdminActivityLogs } from './admin/AdminActivityLogs';
import { AdminAiHomeStudio } from './admin/AdminAiHomeStudio';
import { AdminAnimeManager } from './admin/AdminAnimeManager';
import { AdminAnimePostStudio } from './admin/AdminAnimePostStudio';
import { AdminDataBackup } from './admin/AdminDataBackup';
import { AdminNotifications } from './admin/AdminNotifications';
import { AdminOverview } from './admin/AdminOverview';
import { AdminPuzzleGameStudio } from './admin/AdminPuzzleGameStudio';
import { AdminRatingsStudio } from './admin/AdminRatingsStudio';
import { AdminReviewQuality } from './admin/AdminReviewQuality';
import { AdminSeasonsManager } from './admin/AdminSeasonsManager';
import { AdminSettingsPanel, type SettingsSubTab } from './admin/AdminSettingsPanel';
import { AdminUsersRoles } from './admin/AdminUsersRoles';
import { AdminSubTabBar } from './admin/StudioSharedUI';
import { ROLE_LABELS_AR, type AdminSectionId } from './admin/adminTypes';

interface AdminDashboardViewProps {
  seasons: SeasonOption[];
  settings: AdminSettings;
  adminToken: string | null;
  onTokenChange: (token: string | null) => void;
  onSettingsUpdated: (settings: AdminSettings, siteConfig?: SiteConfigSettings) => void;
  previewMode?: boolean;
  onTogglePreviewMode?: () => void;
  onOverridesChanged: () => void;
  colorTheme?: SiteColorThemeId;
  themeMode?: ThemeMode;
  onSelectColorTheme?: (themeId: SiteColorThemeId, opts?: { switchToDark?: boolean }) => void;
  onToggleThemeMode?: () => void;
}

const NAV_ITEMS: Array<{
  id: AdminSectionId;
  label: string;
  icon: typeof LayoutDashboard;
  group: 'studio' | 'management';
}> = [
  { id: 'ai_home', label: 'الرئيسية (AI اليومي)', icon: Home, group: 'studio' },
  { id: 'post_studio', label: 'صانع بوستات الأنمي', icon: ImageIcon, group: 'studio' },
  { id: 'puzzle_studio', label: 'صانع الألغاز والألعاب', icon: Puzzle, group: 'studio' },
  { id: 'ratings_studio', label: 'صانع صور التقييمات', icon: Star, group: 'studio' },
  { id: 'anime', label: 'الأنميات والمراجعة', icon: Film, group: 'management' },
  { id: 'seasons', label: 'المواسم والجدول', icon: CalendarRange, group: 'management' },
  { id: 'overview', label: 'المتابعة والسجلات', icon: LayoutDashboard, group: 'management' },
  { id: 'backup', label: 'البيانات والفريق', icon: Database, group: 'management' },
  { id: 'settings', label: 'المظهر والهوية والنظام', icon: SettingsIcon, group: 'management' },
];

export function AdminDashboardView({
  seasons,
  settings,
  adminToken,
  onTokenChange,
  onSettingsUpdated,
  previewMode,
  onTogglePreviewMode,
  onOverridesChanged,
  colorTheme: propColorTheme,
  themeMode: propThemeMode,
  onSelectColorTheme: propOnSelectColorTheme,
  onToggleThemeMode: propOnToggleThemeMode,
}: AdminDashboardViewProps) {
  const {
    user: firebaseUser,
    authReady: firebaseAuthReady,
    isAdmin: firebaseIsAdmin,
    adminRole: firebaseAdminRole,
    checkingAdmin: firebaseCheckingAdmin,
    signInWithGoogle,
    signOutFirebase,
  } = useFirebaseAuth();

  const [authChecking, setAuthChecking] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [backendAvailable, setBackendAvailable] = useState<boolean>(() =>
    typeof window === 'undefined'
      ? true
      : !window.location.hostname.toLowerCase().endsWith('.github.io')
  );
  const [localStudioUnlocked, setLocalStudioUnlocked] = useState<boolean>(() =>
    isLocalStudioSessionActive()
  );
  const [localPasscodeConfigured, setLocalPasscodeConfigured] = useState<boolean>(() =>
    hasLocalStudioPasscodeConfigured()
  );
  const [localPasscodeInput, setLocalPasscodeInput] = useState('');
  const [localPasscodeLoading, setLocalPasscodeLoading] = useState(false);
  const [sessionUser, setSessionUser] = useState<AdminSessionUser | null>(null);
  const [googleAuthLoading, setGoogleAuthLoading] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);

  // Auth Inputs
  const [usernameInput, setUsernameInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const isCloudStorage = firebaseAuthReady && isFirebaseAdminSignedIn();
  const isLocalStudioOnly = !adminToken && !firebaseIsAdmin && localStudioUnlocked;
  const effectiveToken =
    adminToken ||
    (firebaseIsAdmin ? FIREBASE_CLOUD_TOKEN : localStudioUnlocked ? LOCAL_STUDIO_TOKEN : null);
  const effectiveUser = useMemo<AdminSessionUser | null>(() => {
    if (sessionUser) return sessionUser;
    if (firebaseIsAdmin && firebaseUser) {
      return {
        userId: 0,
        username: firebaseUser.email || 'admin',
        displayName: firebaseUser.displayName || firebaseUser.email || 'المدير السحابي',
        role: firebaseAdminRole || 'super_admin',
      };
    }
    if (localStudioUnlocked) {
      return {
        userId: 0,
        username: 'local-studio',
        displayName: 'الاستوديو المحلي',
        role: 'editor',
      };
    }
    return null;
  }, [sessionUser, firebaseIsAdmin, firebaseUser, firebaseAdminRole, localStudioUnlocked]);

  // Theme delegation with standalone fallback
  const resolvedColorTheme = propColorTheme ?? loadColorThemePreference() ?? DEFAULT_SITE_COLOR_THEME;
  const resolvedThemeMode = propThemeMode ?? loadThemePreference();
  const handleSelectColorTheme = useCallback(
    (themeId: SiteColorThemeId, opts?: { switchToDark?: boolean }) => {
      if (propOnSelectColorTheme) {
        propOnSelectColorTheme(themeId, opts);
      } else {
        saveColorThemePreference(themeId);
        const mode: ThemeMode = opts?.switchToDark !== false ? 'dark' : resolvedThemeMode;
        if (opts?.switchToDark !== false) saveThemePreference('dark');
        window.dispatchEvent(
          new CustomEvent(SITE_COLOR_THEME_EVENT, { detail: { colorTheme: themeId, mode } })
        );
      }
    },
    [propOnSelectColorTheme, resolvedThemeMode]
  );
  const handleToggleThemeMode = useCallback(() => {
    if (propOnToggleThemeMode) {
      propOnToggleThemeMode();
    } else {
      const next: ThemeMode = resolvedThemeMode === 'dark' ? 'light' : 'dark';
      saveThemePreference(next);
      window.dispatchEvent(
        new CustomEvent(SITE_COLOR_THEME_EVENT, { detail: { mode: next } })
      );
    }
  }, [propOnToggleThemeMode, resolvedThemeMode]);

  // Shell State — land directly in AI Daily Home Studio
  const [activeSection, setActiveSection] = useState<AdminSectionId>('ai_home');
  const [overviewSubTab, setOverviewSubTab] = useState<'analytics' | 'notifications' | 'logs'>(
    'analytics'
  );
  const [animeSubTab, setAnimeSubTab] = useState<'catalog' | 'review'>('catalog');
  const [systemDataSubTab, setSystemDataSubTab] = useState<'backup' | 'users'>('backup');
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>('appearance');
  const [pendingPostDraft, setPendingPostDraft] = useState<{
    nonce: number;
    configJson: string;
  } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [bannerCollapsedMobile, setBannerCollapsedMobile] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  // Cross-section focus state
  const [animeFocusSeason, setAnimeFocusSeason] = useState<string>(settings.activeSeason);
  const [animeFocusId, setAnimeFocusId] = useState<number | null>(null);
  const [adminSeasons, setAdminSeasons] = useState<SeasonOption[] | null>(null);
  const [adminSeasonsTick, setAdminSeasonsTick] = useState(0);

  // Global Search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GlobalSearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const mobileSearchBoxRef = useRef<HTMLDivElement>(null);

  // Toast Feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = useCallback(
    (type: 'success' | 'error', text: string) => {
      let finalText = text;
      if (
        type === 'success' &&
        !firebaseIsAdmin &&
        effectiveToken &&
        !isLocalStudioToken(effectiveToken) &&
        !text.includes('SQLite') &&
        !text.includes('Google') &&
        !text.includes('تصدير') &&
        !text.includes('تنزيل') &&
        !text.includes('تسجيل الدخول')
      ) {
        finalText = `${text} (حُفظ محليًا في SQLite فقط — اربط Google للمزامنة السحابية)`;
      }
      setToast({ type, text: finalText });
    },
    [firebaseIsAdmin, effectiveToken]
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4600);
    return () => clearTimeout(t);
  }, [toast]);

  const onTokenChangeRef = useRef(onTokenChange);
  onTokenChangeRef.current = onTokenChange;
  const verifiedTokenRef = useRef<string | null>(null);

  // Verify auth session only when adminToken actually changes
  useEffect(() => {
    if (adminToken && verifiedTokenRef.current === adminToken) {
      setAuthChecking(false);
      return;
    }

    let cancelled = false;
    setAuthChecking((prev) => (sessionUser ? prev : true));
    fetchAdminAuthStatus(adminToken)
      .then((res) => {
        if (cancelled) return;
        setNeedsSetup(res.needsSetup);
        setBackendAvailable(res.backendAvailable);
        if (res.authenticated && res.user) {
          verifiedTokenRef.current = adminToken;
          setSessionUser(res.user);
        } else {
          verifiedTokenRef.current = null;
          setSessionUser(null);
          if (adminToken) onTokenChangeRef.current(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          verifiedTokenRef.current = null;
          setSessionUser(null);
        }
      })
      .finally(() => {
        if (!cancelled) setAuthChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [adminToken]);

  // Load unread notifications count when logged in
  useEffect(() => {
    if (!effectiveToken || !effectiveUser || isLocalStudioOnly) return;
    let cancelled = false;
    fetchAdminNotifications(effectiveToken)
      .then((res) => {
        if (!cancelled) setUnreadNotifications(res.unreadCount);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [effectiveToken, effectiveUser, isLocalStudioOnly]);

  // Load ALL seasons (including hidden/archived) for admin editing tools
  useEffect(() => {
    if (!effectiveToken || !effectiveUser) {
      setAdminSeasons(null);
      return;
    }
    let cancelled = false;
    fetchAdminSeasons(effectiveToken)
      .then((res) => {
        if (cancelled) return;
        const mapped: SeasonOption[] = sortSeasonOptions(
          res.seasons.map((s) => ({
            key: s.seasonKey,
            season: s.seasonName,
            year: s.year,
            labelAr: s.labelAr,
            labelEn: s.labelEn,
            fullLabel: `${s.labelEn} – ${s.labelAr}`,
            sortOrder: s.sortOrder ?? null,
            isHidden: Boolean(s.isHidden),
          }))
        );
        setAdminSeasons(mapped);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [effectiveToken, effectiveUser, adminSeasonsTick, seasons]);

  // Global Search debounce
  useEffect(() => {
    if (!effectiveToken || !effectiveUser || isLocalStudioOnly || searchQuery.trim().length < 2) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      setSearching(true);
      fetchGlobalAdminSearch(effectiveToken, searchQuery.trim())
        .then((res) => {
          setSearchResults(res);
          setSearchOpen(true);
        })
        .catch(() => {})
        .finally(() => setSearching(false));
    }, 260);
    return () => clearTimeout(timer);
  }, [searchQuery, effectiveToken, effectiveUser]);

  // Close search dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDesktop = searchBoxRef.current?.contains(target);
      const inMobile = mobileSearchBoxRef.current?.contains(target);
      if (!inDesktop && !inMobile) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Close mobile drawer on Escape key
  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileDrawerOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mobileDrawerOpen]);

  const handleGoogleLogin = async () => {
    setAuthError(null);
    setGoogleAuthLoading(true);
    try {
      const user = await signInWithGoogle();
      if (user) {
        showToast('success', `تم الاتصال بحساب ${user.displayName || user.email} عبر Firebase.`);
      }
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'github.io';
        setAuthError(
          `النطاق (${host}) غير مصرح به بعد في Firebase Authentication. أضفه من Firebase Console → Authentication → Settings → Authorized domains ثم أعد المحاولة.`
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError('المتصفح منع نافذة تسجيل الدخول المنبثقة. اسمح بالنوافذ المنبثقة لهذا الموقع وحاول مجددًا.');
      } else if (code === 'auth/popup-closed-by-user') {
        setAuthError('تم إغلاق نافذة تسجيل دخول Google قبل إتمام العملية.');
      } else {
        setAuthError((err as Error).message || 'تعذر تسجيل الدخول عبر Google.');
      }
    } finally {
      setGoogleAuthLoading(false);
    }
  };

  const handleCloudSync = async () => {
    if (!effectiveToken || !firebaseIsAdmin) return;
    setCloudSyncing(true);
    try {
      const res = await syncLocalDatabaseToFirestore(effectiveToken);
      showToast(
        'success',
        `تمت مزامنة البيانات إلى Cloud Firestore (${res.restoredRecords} أنمي، ${res.restoredSeasons} موسم).`
      );
      setAdminSeasonsTick((t) => t + 1);
      onOverridesChanged();
    } catch (err) {
      showToast('error', (err as Error).message || 'تعذر مزامنة البيانات إلى السحابة.');
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleLocalStudioAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setLocalPasscodeLoading(true);
    try {
      if (!localPasscodeConfigured) {
        await setupLocalStudioPasscode(localPasscodeInput);
        setLocalPasscodeConfigured(true);
        setLocalStudioUnlocked(true);
        setLocalPasscodeInput('');
        setActiveSection('ai_home');
        showToast('success', 'تم اعتماد رمز الاستوديو المحلي وفتح أدوات التصميم بنجاح.');
      } else {
        const ok = await verifyLocalStudioPasscode(localPasscodeInput);
        if (!ok) {
          setAuthError('رمز الاستوديو المحلي غير صحيح. حاول مرة أخرى أو أعد تعيين الرمز المحلي.');
          return;
        }
        setLocalStudioUnlocked(true);
        setLocalPasscodeInput('');
        setActiveSection('ai_home');
        showToast('success', 'تم فتح وضع الاستوديو المحلي بنجاح.');
      }
    } catch (err) {
      setAuthError((err as Error).message || 'تعذر التحقق من رمز الاستوديو المحلي.');
    } finally {
      setLocalPasscodeLoading(false);
    }
  };

  const handleResetLocalPasscode = () => {
    resetLocalStudioPasscode();
    setLocalPasscodeConfigured(hasLocalStudioPasscodeConfigured());
    setLocalStudioUnlocked(false);
    setLocalPasscodeInput('');
    setAuthError(null);
    showToast('success', 'تم مسح الرمز المحلي لهذا المتصفح — يمكنك الآن تعيين رمز جديد.');
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!backendAvailable) {
      await handleLocalStudioAuthSubmit(e);
      return;
    }
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = needsSetup
        ? await claimAdminPasscode(
            passcodeInput,
            usernameInput.trim() || undefined,
            displayNameInput.trim() || undefined
          )
        : await loginAdminPasscode(passcodeInput, usernameInput.trim() || undefined);
      verifiedTokenRef.current = res.token;
      setSessionUser(res.user);
      onTokenChangeRef.current(res.token);
      setPasscodeInput('');
      setNeedsSetup(false);
      showToast('success', `مرحبًا ${res.user.displayName}، تم تسجيل الدخول بنجاح.`);
    } catch (err) {
      setAuthError((err as Error).message || 'بيانات الدخول غير صحيحة.');
    } finally {
      setAuthLoading(false);
    }
  };

  const jumpToAnimeEditor = useCallback((seasonKey: string, animeId?: number) => {
    setAnimeFocusSeason(seasonKey);
    setAnimeFocusId(animeId ?? null);
    setAnimeSubTab('catalog');
    setActiveSection('anime');
    setSearchOpen(false);
    setMobileDrawerOpen(false);
  }, []);

  const navigateSection = useCallback(
    (section: AdminSectionId, seasonKey?: string, animeId?: number) => {
      if (
        isLocalStudioOnly &&
        section !== 'ai_home' &&
        section !== 'post_studio' &&
        section !== 'puzzle_studio' &&
        section !== 'ratings_studio' &&
        section !== 'settings'
      ) {
        showToast('error', 'هذا القسم يتطلب تسجيل الدخول عبر Google للوصول لقاعدة البيانات.');
        return;
      }

      // Route consolidated sections seamlessly while preserving all deep links
      let targetSection: AdminSectionId = section;
      if (section === 'notifications') {
        targetSection = 'overview';
        setOverviewSubTab('notifications');
      } else if (section === 'logs') {
        targetSection = 'overview';
        setOverviewSubTab('logs');
      } else if (section === 'overview') {
        setOverviewSubTab('analytics');
      } else if (section === 'review') {
        targetSection = 'anime';
        setAnimeSubTab('review');
      } else if (section === 'anime') {
        setAnimeSubTab('catalog');
      } else if (section === 'content') {
        targetSection = 'settings';
        setSettingsSubTab('identity');
      } else if (section === 'settings') {
        setSettingsSubTab('appearance');
      } else if (section === 'users') {
        targetSection = 'backup';
        setSystemDataSubTab('users');
      } else if (section === 'backup') {
        setSystemDataSubTab('backup');
      }

      if (targetSection === 'anime' && seasonKey) {
        setAnimeFocusSeason(seasonKey);
        setAnimeFocusId(animeId ?? null);
      } else if (targetSection !== 'anime') {
        setAnimeFocusId(null);
      }

      setActiveSection(targetSection);
      setSearchOpen(false);
      setMobileSearchOpen(false);
      setMobileDrawerOpen(false);
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [isLocalStudioOnly, showToast]
  );

  const handleOpenAiDraftInPostStudio = useCallback(
    (configJson: string) => {
      setPendingPostDraft({ nonce: Date.now(), configJson });
      navigateSection('post_studio');
    },
    [navigateSection]
  );

  const handleAnimeNotify = useCallback(
    (msg: string, kind: 'success' | 'error' = 'success') => {
      showToast(kind, msg);
    },
    [showToast]
  );

  const handleNavigateOverviewSection = useCallback(
    (section: AdminSectionId) => {
      navigateSection(section);
    },
    [navigateSection]
  );

  const handleJumpToAnimeSeason = useCallback(
    (seasonKey: string) => {
      jumpToAnimeEditor(seasonKey);
    },
    [jumpToAnimeEditor]
  );

  const handleAdminDataChanged = useCallback(() => {
    setAdminSeasonsTick((t) => t + 1);
    onOverridesChanged();
  }, [onOverridesChanged]);

  const adminSeasonOptions = useMemo(() => adminSeasons ?? seasons, [adminSeasons, seasons]);

  const handleSettingsSaved = useCallback(
    (nextSettings: AdminSettings, nextCfg?: SiteConfigSettings) => {
      onSettingsUpdated(nextSettings, nextCfg);
      handleAdminDataChanged();
    },
    [onSettingsUpdated, handleAdminDataChanged]
  );

  // Auth loading
  if (authChecking || !firebaseAuthReady || firebaseCheckingAdmin) {
    return (
      <section className="mx-auto max-w-md px-4 py-20">
        <div className="h-64 animate-pulse rounded-2xl border border-[#101318]/10 bg-white dark:border-white/10 dark:bg-[#181B22]" />
      </section>
    );
  }

  // Unauthenticated View (Google Cloud Auth or Passcode)
  if (!effectiveToken || !effectiveUser) {
    return (
      <section className="mx-auto max-w-md px-3 py-8 sm:px-4 sm:py-20">
        <form
          noValidate
          onSubmit={handleAuthSubmit}
          className="rounded-2xl border border-[#101318]/12 bg-white dark:border-white/12 dark:bg-[#181B22] surface-elevated p-5 sm:p-8 space-y-5"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#E60066]/15 text-[#E60066]">
              {needsSetup ? <KeyRound className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-[#101318] dark:text-[#F5F5F5]">
                {needsSetup ? 'تفعيل استوديو OtakuFlQma' : 'تسجيل الدخول لاستوديو الإدارة'}
              </h1>
              <p className="text-xs text-[#4B5563] dark:text-[#BEBBB5]">
                بوابة المشرف الحصرية — إدارة المواسم وصناعة بوستات وألغاز الأنمي وحفظها سحابيًا.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="rounded-xl border border-[#D4AF65]/35 bg-[#D4AF65]/8 px-3.5 py-2.5 text-[11px] text-[#101318] dark:text-[#F5F5F5]">
              <p className="font-bold text-[#9A721E] dark:text-[#D4AF65]">
                1. الدخول السحابي عبر Google (موصى به)
              </p>
              <p className="mt-0.5 text-[#4B5563] dark:text-[#BEBBB5] leading-relaxed">
                يحفظ المواسم وأعمال الأنمي مباشرة في Cloud Firestore للوصول إليها من أي جهاز.
              </p>
            </div>

            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={googleAuthLoading}
              data-testid="admin-google-login-btn"
              className="flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl border border-[#D4AF65]/45 bg-[#101318] dark:bg-white/[0.06] py-2.5 text-sm font-bold text-white hover:bg-[#1E222B] dark:hover:bg-white/[0.12] disabled:opacity-60 transition-colors"
            >
              <Cloud className="h-4 w-4 text-[#D4AF65]" />
              <span>
                {googleAuthLoading
                  ? 'جارٍ الاتصال بحساب Google...'
                  : 'تسجيل الدخول عبر Google (Firebase Cloud)'}
              </span>
            </button>
          </div>

          {firebaseUser && !firebaseIsAdmin && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
              <span>الحساب ({firebaseUser.email}) غير مسجل كمدير سحابي.</span>
              <button
                type="button"
                onClick={() => void signOutFirebase()}
                className="min-h-[36px] underline font-bold shrink-0"
              >
                تبديل الحساب
              </button>
            </div>
          )}

          {authError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs font-semibold leading-relaxed text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          {backendAvailable ? (
            <>
              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[#101318]/10 dark:border-white/10" />
                <span className="mx-3 shrink text-[11px] font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                  2. أو رمز الإدارة المحلي (SQLite فقط)
                </span>
                <div className="flex-grow border-t border-[#101318]/10 dark:border-white/10" />
              </div>

              <div
                data-testid="admin-local-passcode-warning"
                className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-900 dark:text-amber-200"
              >
                <strong>ملاحظة هامة:</strong> الدخول عبر رمز المرور يدير قاعدة SQLite المحلية على السيرفر فقط،{' '}
                <strong>ولا يزامن التعديلات مع Cloud Firestore</strong> ما لم تربط حساب Google الإداري.
              </div>

              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                    اسم المستخدم {needsSetup ? '(افتراضي: admin)' : '(اختياري للمدير العام)'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    placeholder="admin"
                    className="min-h-[46px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2.5 text-base sm:text-sm text-[#101318] dark:text-[#F5F5F5] outline-none focus:border-[#E60066]"
                  />
                </div>

                {needsSetup && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                      الاسم المعروض في اللوحة
                    </label>
                    <input
                      type="text"
                      value={displayNameInput}
                      onChange={(e) => setDisplayNameInput(e.target.value)}
                      placeholder="المدير العام"
                      className="min-h-[46px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2.5 text-base sm:text-sm text-[#101318] dark:text-[#F5F5F5] outline-none focus:border-[#E60066]"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                    رمز المرور (Passcode)
                  </label>
                  <input
                    type="password"
                    dir="ltr"
                    required
                    minLength={needsSetup ? 6 : 1}
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder="••••••••"
                    className="min-h-[46px] w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] px-3 py-2.5 text-base sm:text-sm text-[#101318] dark:text-[#F5F5F5] outline-none focus:border-[#E60066]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="min-h-[48px] w-full rounded-xl bg-[#E60066] py-2.5 text-sm font-bold text-white hover:bg-[#FF1A75] disabled:opacity-60"
              >
                {authLoading
                  ? 'جارٍ التحقق...'
                  : needsSetup
                    ? 'اعتماد الرمز والدخول'
                    : 'دخول لوحة الإدارة'}
              </button>
            </>
          ) : (
            <div
              data-testid="admin-local-studio-passcode-box"
              className="space-y-3 rounded-xl border border-[#101318]/12 bg-[#F6F7F9]/80 p-3.5 dark:border-white/12 dark:bg-[#101318]/60"
            >
              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-[#101318]/10 dark:border-white/10" />
                <span className="mx-3 shrink text-[11px] font-bold text-[#101318] dark:text-[#F5F5F5]">
                  2. أو وضع الاستوديو المحلي برمز مرور
                </span>
                <div className="flex-grow border-t border-[#101318]/10 dark:border-white/10" />
              </div>

              <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-[11px] leading-relaxed text-sky-900 dark:text-sky-200">
                <strong>يعمل مباشرة على GitHub Pages:</strong> يفتح استوديو تصميم البوستات والألغاز والتقييمات، وجلب
                الأخبار والترجمة وحفظ القوالب في هذا المتصفح بدون خادم (دون تعديل قاعدة البيانات السحابية).
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-[#4B5563] dark:text-[#BEBBB5]">
                    {localPasscodeConfigured
                      ? 'أدخل رمز الاستوديو المحلي (Passcode)'
                      : 'تعيين رمز استوديو محلي (أول مرة على هذا المتصفح)'}
                  </label>
                  {localPasscodeConfigured && (
                    <button
                      type="button"
                      onClick={handleResetLocalPasscode}
                      className="min-h-[36px] text-[11px] font-bold text-[#E60066] hover:underline"
                    >
                      تغيير / مسح الرمز
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  dir="ltr"
                  required
                  minLength={4}
                  value={localPasscodeInput}
                  onChange={(e) => setLocalPasscodeInput(e.target.value)}
                  placeholder={localPasscodeConfigured ? '••••••••' : 'اكتب رمزاً من 4 أحرف/أرقام فأكثر'}
                  className="min-h-[46px] w-full rounded-lg border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#101318] px-3 py-2.5 text-base sm:text-sm text-[#101318] dark:text-[#F5F5F5] outline-none focus:border-[#E60066]"
                />
              </div>

              <button
                type="submit"
                disabled={localPasscodeLoading || localPasscodeInput.trim().length < 4}
                data-testid="local-studio-passcode-submit-btn"
                className="min-h-[48px] w-full rounded-xl bg-[#E60066] py-2.5 text-sm font-bold text-white hover:bg-[#FF1A75] disabled:opacity-55"
              >
                {localPasscodeLoading
                  ? 'جارٍ التحقق...'
                  : localPasscodeConfigured
                    ? 'دخول وضع الاستوديو المحلي'
                    : 'حفظ الرمز وفتح الاستوديو'}
              </button>
            </div>
          )}
        </form>
      </section>
    );
  }

  const visibleGroups = isLocalStudioOnly
    ? ([
        { key: 'studio', title: 'استوديو التصميم والمحتوى' },
        { key: 'management', title: 'المظهر والإعدادات' },
      ] as const)
    : ([
        { key: 'studio', title: 'استوديو التصميم والمحتوى' },
        { key: 'management', title: 'إدارة المنصة والنظام' },
      ] as const);

  const renderSidebarLinks = (isMobile = false) => (
    <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-4">
      {visibleGroups.map((grp) => (
        <div key={grp.key} className="space-y-1">
          {(!sidebarCollapsed || isMobile) && (
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#4B5563] dark:text-[#BEBBB5]/70">
              {grp.title}
            </p>
          )}
          {NAV_ITEMS.filter(
            (item) =>
              item.group === grp.key &&
              (!isLocalStudioOnly || item.group === 'studio' || item.id === 'settings')
          ).map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => navigateSection(item.id)}
                className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                  isMobile ? 'min-h-[44px] py-3' : 'py-2.5'
                } ${
                  active
                    ? 'bg-[#E60066] text-white shadow-sm'
                    : 'text-[#374151] hover:bg-[#F6F7F9] hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:bg-white/[0.06] dark:hover:text-[#F5F5F5]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" />
                  {(!sidebarCollapsed || isMobile) && (
                    <span className="truncate">{item.label}</span>
                  )}
                </span>
                {item.id === 'overview' && unreadNotifications > 0 && (
                  <span
                    className={`font-mono-nums rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      active
                        ? 'bg-white text-[#E60066]'
                        : 'bg-[#E60066] text-white'
                    }`}
                  >
                    {unreadNotifications}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}
      {isLocalStudioOnly && (!sidebarCollapsed || isMobile) && (
        <div className="mx-1 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-[11px] leading-relaxed text-sky-900 dark:text-sky-200 space-y-2">
          <p className="font-bold">وضع الاستوديو المحلي</p>
          <p className="text-[10px] opacity-90">
            لإدارة المواسم وتعديل الأنميات والمزامنة السحابية، سجّل الدخول عبر Google.
          </p>
          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={googleAuthLoading}
            className="w-full rounded-lg bg-[#101318] py-1.5 text-[11px] font-bold text-white hover:bg-[#1E222B] dark:bg-[#D4AF65] dark:text-[#101318]"
          >
            {googleAuthLoading ? 'جارٍ الاتصال...' : 'ربط Google الآن'}
          </button>
        </div>
      )}
    </nav>
  );

  const activeSectionMeta = NAV_ITEMS.find((n) => n.id === activeSection) ?? NAV_ITEMS[0];

  const renderSearchDropdown = () => {
    if (!searchOpen || !searchResults) return null;
    return (
      <div className="absolute right-0 left-0 top-full z-40 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-[#101318]/15 bg-white dark:border-white/15 dark:bg-[#181B22] shadow-2xl p-3 space-y-3 text-xs">
        {searchResults.anime.length === 0 &&
        searchResults.seasons.length === 0 &&
        searchResults.pages.length === 0 &&
        searchResults.logs.length === 0 ? (
          <p className="py-4 text-center text-[#4B5563] dark:text-[#BEBBB5]">
            لا توجد نتائج مطابقة لـ "{searchQuery}"
          </p>
        ) : (
          <>
            {searchResults.anime.length > 0 && (
              <div className="space-y-1">
                <p className="text-[10px] font-bold text-[#9A721E] dark:text-[#D4AF65]">
                  الأنميات
                </p>
                {searchResults.anime.map((a) => (
                  <button
                    key={`${a.seasonKey}-${a.id}`}
                    type="button"
                    onClick={() => jumpToAnimeEditor(a.seasonKey, a.id)}
                    className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg p-2 text-right hover:bg-[#F6F7F9] dark:hover:bg-[#101318]"
                  >
                    <span className="font-semibold text-[#101318] dark:text-[#F5F5F5] truncate">
                      {a.title}
                    </span>
                    <span className="font-mono-nums text-[10px] text-[#4B5563] dark:text-[#BEBBB5] shrink-0">
                      {a.seasonKey}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {searchResults.seasons.length > 0 && (
              <div className="space-y-1">
                <p className="text-[10px] font-bold text-[#9A721E] dark:text-[#D4AF65]">
                  المواسم
                </p>
                {searchResults.seasons.map((s) => (
                  <button
                    key={s.seasonKey}
                    type="button"
                    onClick={() => navigateSection('seasons')}
                    className="flex min-h-[42px] w-full items-center justify-between rounded-lg p-2 text-right hover:bg-[#F6F7F9] dark:hover:bg-[#101318]"
                  >
                    <span className="font-semibold text-[#101318] dark:text-[#F5F5F5]">
                      {s.labelAr}
                    </span>
                    <span className="font-mono-nums text-[10px] text-[#4B5563] dark:text-[#BEBBB5]">
                      {s.seasonKey}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {searchResults.pages.length > 0 && (
              <div className="space-y-1">
                <p className="text-[10px] font-bold text-[#9A721E] dark:text-[#D4AF65]">
                  صفحات المحتوى
                </p>
                {searchResults.pages.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => navigateSection('content')}
                    className="block min-h-[42px] w-full rounded-lg p-2 text-right hover:bg-[#F6F7F9] dark:hover:bg-[#101318]"
                  >
                    <p className="font-semibold text-[#101318] dark:text-[#F5F5F5]">
                      {p.title}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-[1600px] overflow-x-clip px-1.5 py-2 sm:px-4 sm:py-4 lg:px-6">
      <div className="flex min-h-[calc(100vh-9rem)] max-w-full overflow-x-clip rounded-2xl border border-[#101318]/12 bg-[#F6F7F9] dark:border-white/[0.08] dark:bg-[#101318]">
        {/* Desktop Collapsible Sidebar */}
        <aside
          className={`hidden lg:flex flex-col shrink-0 border-l border-[#101318]/10 bg-white dark:border-white/[0.08] dark:bg-[#181B22] transition-all duration-200 ${
            sidebarCollapsed ? 'w-[74px]' : 'w-64'
          }`}
        >
          <div className="flex h-14 items-center justify-between border-b border-[#101318]/10 dark:border-white/[0.08] px-3">
            {!sidebarCollapsed && (
              <span className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5] truncate">
                نظام إدارة OtakuFlQma
              </span>
            )}
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label="طي أو توسيع القائمة الجانبية"
              className="rounded-lg p-1.5 text-[#4B5563] hover:text-[#101318] dark:text-[#BEBBB5] dark:hover:text-[#F5F5F5]"
            >
              {sidebarCollapsed ? (
                <PanelRightOpen className="h-4 w-4" />
              ) : (
                <PanelRightClose className="h-4 w-4" />
              )}
            </button>
          </div>
          {renderSidebarLinks(false)}
        </aside>

        {/* Mobile Drawer Overlay */}
        {mobileDrawerOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="قائمة أقسام الإدارة"
            className="fixed inset-0 z-50 flex justify-start lg:hidden bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileDrawerOpen(false)}
          >
            <aside
              onClick={(e) => e.stopPropagation()}
              className="flex h-full w-72 max-w-[85vw] flex-col border-l border-[#101318]/10 bg-white shadow-2xl dark:border-white/10 dark:bg-[#181B22]"
            >
              <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#101318]/10 dark:border-white/10 px-4">
                <span className="font-display text-sm font-bold text-[#101318] dark:text-[#F5F5F5]">
                  لوحة الإدارة CMS
                </span>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="إغلاق قائمة الإدارة"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#101318]/12 text-[#4B5563] hover:text-[#101318] dark:border-white/12 dark:text-[#BEBBB5] dark:hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {renderSidebarLinks(true)}
            </aside>
          </div>
        )}

        {/* Workspace Main Column */}
        <div className="flex flex-1 flex-col min-w-0">
          {/* Compact Single-Row Mobile Topbar + Full Desktop Topbar */}
          <header className="sticky top-0 z-30 border-b border-[#101318]/10 bg-white/95 dark:border-white/[0.08] dark:bg-[#181B22]/95 px-2.5 sm:px-4 py-1.5 sm:py-2.5 backdrop-blur-md">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(true)}
                  aria-label="فتح قائمة الإدارة"
                  aria-expanded={mobileDrawerOpen}
                  className="inline-flex h-10 w-10 sm:w-auto sm:px-2.5 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#101318]/15 bg-[#F6F7F9] text-xs font-bold text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-[#F5F5F5] lg:hidden"
                >
                  <Menu className="h-4 w-4 shrink-0" />
                  <span className="hidden sm:inline">القائمة</span>
                </button>

                {/* Mobile compact section title + optional search toggle */}
                <span className="font-display text-xs font-extrabold text-[#101318] dark:text-white truncate sm:hidden">
                  {activeSectionMeta.label}
                </span>

                {/* Desktop/Tablet Inline Search or Local Studio Label */}
                {isLocalStudioOnly ? (
                  <div className="hidden sm:flex items-center gap-2 min-w-0">
                    <span className="font-display text-xs sm:text-sm font-bold text-[#101318] dark:text-[#F5F5F5] truncate">
                      استوديو التصميم المحلي — OtakuFlQma
                    </span>
                  </div>
                ) : (
                  <div ref={searchBoxRef} className="relative hidden sm:block flex-1 min-w-0 max-w-md">
                    <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4B5563] dark:text-[#BEBBB5]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onFocus={() => searchResults && setSearchOpen(true)}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="بحث شامل: أنمي، موسم، صفحة، سجل نشاط..."
                      className="w-full rounded-lg border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] pr-9 pl-3 py-1.5 text-xs text-[#101318] dark:text-[#F5F5F5] outline-none focus:border-[#E60066]"
                    />
                    {searching && (
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] text-[#E60066]">
                        ...
                      </span>
                    )}
                    {renderSearchDropdown()}
                  </div>
                )}
              </div>

              {/* Right Controls (compact icons on <sm, full labels on sm+) */}
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {!isLocalStudioOnly && (
                  <button
                    type="button"
                    onClick={() => setMobileSearchOpen((o) => !o)}
                    aria-label="بحث شامل"
                    aria-expanded={mobileSearchOpen}
                    className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border text-xs sm:hidden ${
                      mobileSearchOpen
                        ? 'border-[#E60066] bg-[#E60066]/10 text-[#E60066]'
                        : 'border-[#101318]/15 bg-[#F6F7F9] text-[#101318] dark:border-white/15 dark:bg-[#101318] dark:text-white'
                    }`}
                  >
                    <Search className="h-4 w-4" />
                  </button>
                )}

                <span
                  title={
                    isCloudStorage
                      ? 'التعديلات والقوالب تُحفظ سحابيًا في Firebase Cloud Firestore'
                      : isLocalStudioOnly
                        ? 'وضع الاستوديو المحلي: القوالب والطابور تُحفظ محليًا في هذا المتصفح'
                        : 'التعديلات تُحفظ محليًا في قاعدة SQLite على السيرفر'
                  }
                  className={`hidden sm:inline-flex h-10 sm:h-auto items-center gap-1.5 rounded-lg border px-2 sm:px-2.5 sm:py-1.5 text-[11px] font-bold whitespace-nowrap ${
                    isCloudStorage
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : isLocalStudioOnly
                        ? 'border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                        : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                  }`}
                >
                  {isCloudStorage ? (
                    <Cloud className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Database className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>
                    {isCloudStorage
                      ? 'سحابي Firestore'
                      : isLocalStudioOnly
                        ? 'استوديو محلي'
                        : 'محلي SQLite'}
                  </span>
                </span>

                {firebaseIsAdmin ? (
                  <button
                    type="button"
                    onClick={handleCloudSync}
                    disabled={cloudSyncing}
                    title="مزامنة البيانات المحلية إلى Firebase Cloud Firestore"
                    aria-label="مزامنة سحابية"
                    className="inline-flex h-10 sm:h-auto min-w-[40px] items-center justify-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 sm:py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${cloudSyncing ? 'animate-spin' : ''}`} />
                    <span className="hidden sm:inline">
                      {cloudSyncing ? 'جارٍ المزامنة...' : 'متصل بـ Firestore'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleGoogleLogin}
                    disabled={googleAuthLoading}
                    title="اربط حساب Google لحفظ التعديلات في سحابة Firebase Firestore بشكل دائم"
                    aria-label="ربط Google للسحابة"
                    className="inline-flex h-10 sm:h-auto min-w-[40px] items-center justify-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/10 px-2.5 sm:py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-500/20"
                  >
                    <Cloud className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">ربط Google للسحابة</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => navigateSection('settings')}
                  title="ثيمات وألوان الموقع والإعدادات"
                  aria-label="ثيمات وألوان الموقع"
                  className={`flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-lg border transition-colors ${
                    activeSection === 'settings'
                      ? 'border-[#E60066] bg-[#E60066]/12 text-[#E60066]'
                      : 'border-[#101318]/15 dark:border-white/15 text-[#4B5563] dark:text-[#BEBBB5] hover:border-[#E60066] hover:text-[#101318] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  <Palette className="h-4 w-4" />
                </button>

                {!isLocalStudioOnly && (
                  <button
                    type="button"
                    onClick={() => navigateSection('notifications')}
                    aria-label="الإشعارات"
                    className="relative flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-[#101318]/15 dark:border-white/15 text-[#4B5563] dark:text-[#BEBBB5] hover:text-[#101318] dark:hover:text-[#F5F5F5]"
                  >
                    <Bell className="h-4 w-4" />
                    {unreadNotifications > 0 && (
                      <span className="absolute -top-1 -left-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E60066] px-1 font-mono-nums text-[9px] font-bold text-white">
                        {unreadNotifications}
                      </span>
                    )}
                  </button>
                )}

                <div className="hidden md:flex flex-col items-end px-2 leading-tight">
                  <span className="text-xs font-bold text-[#101318] dark:text-[#F5F5F5]">
                    {effectiveUser.displayName}
                  </span>
                  <span className="text-[10px] text-[#9A721E] dark:text-[#D4AF65]">
                    {isLocalStudioOnly ? 'وضع التصميم المحلي' : ROLE_LABELS_AR[effectiveUser.role]}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    verifiedTokenRef.current = null;
                    onTokenChangeRef.current(null);
                    setSessionUser(null);
                    setLocalStudioSessionActive(false);
                    setLocalStudioUnlocked(false);
                    void signOutFirebase();
                  }}
                  title="تسجيل الخروج"
                  aria-label="تسجيل الخروج"
                  className="inline-flex h-10 sm:h-auto min-w-[40px] items-center justify-center gap-1 rounded-lg border border-rose-500/35 px-2.5 sm:py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/10"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">خروج</span>
                </button>
              </div>
            </div>

            {/* Mobile Expandable Search Drawer Row */}
            {!isLocalStudioOnly && mobileSearchOpen && (
              <div ref={mobileSearchBoxRef} className="relative mt-2 sm:hidden">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4B5563] dark:text-[#BEBBB5]" />
                <input
                  type="text"
                  autoFocus
                  value={searchQuery}
                  onFocus={() => searchResults && setSearchOpen(true)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث عن أنمي، موسم، صفحة..."
                  className="min-h-[44px] w-full rounded-xl border border-[#101318]/15 bg-[#F6F7F9] dark:border-white/15 dark:bg-[#101318] pr-10 pl-10 py-2 text-base text-[#101318] dark:text-[#F5F5F5] outline-none focus:border-[#E60066]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchResults(null);
                    }}
                    aria-label="مسح البحث"
                    className="absolute left-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#646B7A]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
                {renderSearchDropdown()}
              </div>
            )}
          </header>

          {/* Persistent Cloud vs Local Storage Status Banner (compact/collapsible on mobile so studio appears fast) */}
          {!bannerCollapsedMobile && (
            <>
              {firebaseIsAdmin ? (
                <div
                  data-testid="admin-cloud-connected-banner"
                  className="mx-2.5 mt-2 sm:mx-6 sm:mt-3 flex items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 sm:px-3.5 sm:py-2 text-[11px] sm:text-xs text-emerald-900 dark:text-emerald-200"
                >
                  <span className="flex items-center gap-2 font-semibold min-w-0">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span className="truncate sm:whitespace-normal">
                      متصل سحابيًا عبر Google ({firebaseUser?.email || 'حساب الإدارة'}) — جميع التعديلات تُحفظ في Cloud Firestore مباشرة.
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setBannerCollapsedMobile(true)}
                    aria-label="إخفاء الشريط"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-black/10 sm:hidden"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : isLocalStudioOnly ? (
                <div
                  data-testid="admin-local-studio-banner"
                  role="status"
                  className="mx-2.5 mt-2 sm:mx-6 sm:mt-3 flex flex-wrap items-center justify-between gap-2 sm:gap-3 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 sm:px-4 sm:py-2.5 text-[11px] sm:text-xs text-sky-950 dark:text-sky-100"
                >
                  <span className="flex items-center gap-2 font-semibold leading-relaxed min-w-0 flex-1">
                    <KeyRound className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                    <span className="line-clamp-2 sm:line-clamp-none">
                      <strong>وضع الاستوديو المحلي:</strong> تصميم وتصدير الصور وجلب الأخبار والترجمة وحفظ القوالب محليًا في المتصفح.
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleGoogleLogin}
                      disabled={googleAuthLoading}
                      className="inline-flex min-h-[36px] sm:min-h-0 shrink-0 items-center gap-1.5 rounded-lg bg-[#101318] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1E222B] dark:bg-[#D4AF65] dark:text-[#101318] disabled:opacity-60"
                    >
                      <Cloud className="h-3.5 w-3.5" />
                      {googleAuthLoading ? 'جارٍ الاتصال...' : 'ربط Google'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBannerCollapsedMobile(true)}
                      aria-label="إخفاء الشريط"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-black/10 sm:hidden"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  data-testid="admin-local-only-banner"
                  role="status"
                  className="mx-2.5 mt-2 sm:mx-6 sm:mt-3 flex flex-wrap items-center justify-between gap-2 sm:gap-3 rounded-xl border border-amber-500/45 bg-amber-500/12 px-3 py-2 sm:px-4 sm:py-2.5 text-[11px] sm:text-xs text-amber-950 dark:text-amber-100"
                >
                  <span className="flex items-center gap-2 font-semibold leading-relaxed min-w-0 flex-1">
                    <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span className="line-clamp-2 sm:line-clamp-none">
                      <strong>وضع محلي فقط (SQLite):</strong> التعديلات تُحفظ محليًا فقط حتى تسجيل الدخول بحساب Google الإداري.
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleGoogleLogin}
                      disabled={googleAuthLoading}
                      className="inline-flex min-h-[36px] sm:min-h-0 shrink-0 items-center gap-1.5 rounded-lg bg-[#101318] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1E222B] dark:bg-[#D4AF65] dark:text-[#101318] disabled:opacity-60"
                    >
                      <Cloud className="h-3.5 w-3.5" />
                      {googleAuthLoading ? 'جارٍ الاتصال...' : 'ربط Google'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBannerCollapsedMobile(true)}
                      aria-label="إخفاء الشريط"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-black/10 sm:hidden"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Global Floating Toast (stays visible above z-50 modals) */}
          {toast && (
            <div className="fixed top-3 left-3 right-3 sm:right-auto sm:top-4 sm:left-4 sm:w-full sm:max-w-md z-[80]">
              <div
                role="status"
                className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 sm:px-4 sm:py-3 text-xs font-semibold shadow-2xl backdrop-blur-md ${
                  toast.type === 'success'
                    ? 'border-emerald-500/45 bg-emerald-50/95 text-emerald-900 dark:bg-emerald-950/95 dark:text-emerald-100'
                    : 'border-rose-500/50 bg-rose-50/95 text-rose-900 dark:bg-rose-950/95 dark:text-rose-100'
                }`}
              >
                <span className="flex items-center gap-2">
                  {toast.type === 'success' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
                  )}
                  <span>{toast.text}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setToast(null)}
                  aria-label="إغلاق التنبيه"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Active Section Content */}
          <div className="flex-1 p-2.5 sm:p-5 lg:p-6 pb-20 lg:pb-6">
            {activeSection === 'ai_home' && (
              <AdminAiHomeStudio
                seasons={adminSeasonOptions}
                activeSeasonKey={settings.activeSeason}
                customLogoUrl={settings.customLogoUrl}
                token={effectiveToken}
                onOpenInPostStudio={handleOpenAiDraftInPostStudio}
                onToast={showToast}
              />
            )}

            {activeSection === 'post_studio' && (
              <AdminAnimePostStudio
                seasons={adminSeasonOptions}
                activeSeasonKey={settings.activeSeason}
                customLogoUrl={settings.customLogoUrl}
                token={effectiveToken}
                pendingDraft={pendingPostDraft}
                onToast={showToast}
              />
            )}

            {activeSection === 'puzzle_studio' && (
              <AdminPuzzleGameStudio
                seasons={adminSeasonOptions}
                activeSeasonKey={settings.activeSeason}
                customLogoUrl={settings.customLogoUrl}
                token={effectiveToken}
                onToast={showToast}
              />
            )}

            {activeSection === 'ratings_studio' && (
              <AdminRatingsStudio
                seasons={adminSeasonOptions}
                activeSeasonKey={settings.activeSeason}
                customLogoUrl={settings.customLogoUrl}
                token={effectiveToken}
                onToast={showToast}
              />
            )}

            {activeSection === 'overview' && (
              <div className="space-y-5">
                <AdminSubTabBar
                  ariaLabel="أقسام المتابعة والسجلات"
                  activeTab={overviewSubTab}
                  onChange={setOverviewSubTab}
                  tabs={[
                    { id: 'analytics', label: 'النظرة العامة والإحصائيات', Icon: LayoutDashboard },
                    {
                      id: 'notifications',
                      label: 'التنبيهات والإشعارات',
                      Icon: Bell,
                      badge: unreadNotifications,
                    },
                    { id: 'logs', label: 'سجل النشاطات', Icon: Activity },
                  ]}
                />
                {overviewSubTab === 'analytics' && (
                  <AdminOverview
                    token={effectiveToken}
                    onNavigateSection={handleNavigateOverviewSection}
                  />
                )}
                {overviewSubTab === 'notifications' && (
                  <AdminNotifications
                    token={effectiveToken}
                    onUnreadCountChange={setUnreadNotifications}
                    onNavigateTarget={navigateSection}
                    onToast={showToast}
                  />
                )}
                {overviewSubTab === 'logs' && (
                  <AdminActivityLogs token={effectiveToken} onToast={showToast} />
                )}
              </div>
            )}

            {activeSection === 'anime' && (
              <div className="space-y-5">
                <AdminSubTabBar
                  ariaLabel="أقسام إدارة الأنميات والمراجعة"
                  activeTab={animeSubTab}
                  onChange={setAnimeSubTab}
                  tabs={[
                    { id: 'catalog', label: 'كتالوج الأنمي', Icon: Film },
                    { id: 'review', label: 'المراجعة والجودة وفحص الجدول', Icon: ClipboardCheck },
                  ]}
                />
                {animeSubTab === 'catalog' && (
                  <AdminAnimeManager
                    token={effectiveToken}
                    role={effectiveUser.role}
                    seasons={adminSeasonOptions}
                    initialSeasonKey={animeFocusSeason}
                    initialFocusAnimeId={animeFocusId}
                    onDataChanged={handleAdminDataChanged}
                    onNotify={handleAnimeNotify}
                  />
                )}
                {animeSubTab === 'review' && (
                  <AdminReviewQuality
                    token={effectiveToken}
                    role={effectiveUser.role}
                    seasons={adminSeasonOptions}
                    activeSeasonKey={settings.activeSeason}
                    onJumpToAnime={jumpToAnimeEditor}
                    onDataUpdated={handleAdminDataChanged}
                    onToast={showToast}
                  />
                )}
              </div>
            )}

            {activeSection === 'seasons' && (
              <AdminSeasonsManager
                token={effectiveToken}
                role={effectiveUser.role}
                activeSeasonKey={settings.activeSeason}
                isCloudConnected={firebaseIsAdmin}
                onSeasonChanged={handleAdminDataChanged}
                onJumpToAnimeSeason={handleJumpToAnimeSeason}
                onToast={showToast}
              />
            )}

            {activeSection === 'backup' && (
              <div className="space-y-5">
                <AdminSubTabBar
                  ariaLabel="أقسام البيانات والفريق"
                  activeTab={systemDataSubTab}
                  onChange={setSystemDataSubTab}
                  tabs={[
                    { id: 'backup', label: 'الاستيراد والنسخ الاحتياطي', Icon: Database },
                    { id: 'users', label: 'الفريق والصلاحيات', Icon: Shield },
                  ]}
                />
                {systemDataSubTab === 'backup' && (
                  <AdminDataBackup
                    token={effectiveToken}
                    role={effectiveUser.role}
                    seasons={adminSeasonOptions}
                    activeSeasonKey={settings.activeSeason}
                    isCloudConnected={firebaseIsAdmin}
                    onDataRestored={handleAdminDataChanged}
                    onToast={showToast}
                  />
                )}
                {systemDataSubTab === 'users' && (
                  <AdminUsersRoles
                    token={effectiveToken}
                    role={effectiveUser.role}
                    currentUsername={effectiveUser.username}
                    onToast={showToast}
                  />
                )}
              </div>
            )}

            {activeSection === 'settings' && (
              <AdminSettingsPanel
                token={effectiveToken}
                role={effectiveUser.role}
                seasons={adminSeasonOptions}
                isLocalStudioOnly={isLocalStudioOnly}
                colorTheme={resolvedColorTheme}
                themeMode={resolvedThemeMode}
                activeSubTab={settingsSubTab}
                onSubTabChange={setSettingsSubTab}
                onSelectColorTheme={handleSelectColorTheme}
                onToggleThemeMode={handleToggleThemeMode}
                onSettingsSaved={handleSettingsSaved}
                onContentSaved={handleAdminDataChanged}
                onToast={showToast}
              />
            )}
          </div>
        </div>
      </div>

      {/* Persistent Fixed Mobile Bottom Navigation Bar (<lg only) */}
      <nav
        aria-label="التنقل السفلي السريع"
        data-testid="mobile-bottom-nav"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#101318]/12 bg-white/95 backdrop-blur-md shadow-[0_-8px_28px_rgba(0,0,0,0.12)] dark:border-white/10 dark:bg-[#14171F]/95 dark:shadow-[0_-8px_28px_rgba(0,0,0,0.55)] pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <div className="mx-auto grid max-w-xl grid-cols-5 items-stretch">
          {(
            [
              { id: 'ai_home' as const, label: 'الرئيسية', Icon: Home },
              { id: 'post_studio' as const, label: 'البوستات', Icon: ImageIcon },
              { id: 'puzzle_studio' as const, label: 'الألغاز', Icon: Puzzle },
              { id: 'ratings_studio' as const, label: 'التقييمات', Icon: Star },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigateSection(id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
                  active
                    ? 'text-[#E60066] dark:text-[#FF4D94]'
                    : 'text-[#4B5563] hover:text-[#101318] dark:text-[#A5A7AE] dark:hover:text-white'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 inset-x-3 h-[2.5px] rounded-b-full bg-[#E60066]"
                  />
                )}
                <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                <span className="truncate max-w-full">{label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="المزيد من الأقسام"
            className={`relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
              mobileDrawerOpen ||
              (activeSection !== 'ai_home' &&
                activeSection !== 'post_studio' &&
                activeSection !== 'puzzle_studio' &&
                activeSection !== 'ratings_studio')
                ? 'text-[#E60066] dark:text-[#FF4D94]'
                : 'text-[#4B5563] hover:text-[#101318] dark:text-[#A5A7AE] dark:hover:text-white'
            }`}
          >
            <span className="relative">
              <Menu className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              {!isLocalStudioOnly && unreadNotifications > 0 && (
                <span className="absolute -top-1 -left-2 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-[#E60066] px-1 font-mono-nums text-[9px] font-bold text-white">
                  {unreadNotifications > 9 ? '9+' : unreadNotifications}
                </span>
              )}
            </span>
            <span className="truncate max-w-full">
              {isLocalStudioOnly ? 'القائمة' : 'المزيد'}
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
}
