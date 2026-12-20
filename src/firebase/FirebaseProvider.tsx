import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { AdminRole } from '../types/anime';
import { OperationType, handleFirestoreError } from './errors';
import { setFirebaseAdminSession } from './firestoreStore';
import { auth, db, googleProvider, testConnection } from './index';

const BOOTSTRAPPED_ADMIN_EMAILS = new Set([
  'mr.moataz.tawfik@gmail.com',
  'ahmed.sa3d.ahmed92@gmail.com',
]);

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  adminRole: AdminRole | null;
  checkingAdmin: boolean;
  signInWithGoogle: () => Promise<User | null>;
  signOutFirebase: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue>({
  user: null,
  authReady: false,
  isAdmin: false,
  adminRole: null,
  checkingAdmin: true,
  signInWithGoogle: async () => null,
  signOutFirebase: async () => {},
});

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminRole, setAdminRole] = useState<AdminRole | null>(null);
  const [checkingAdmin, setCheckingAdmin] = useState(true);

  useEffect(() => {
    void testConnection();
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setFirebaseAdminSession(false);
        setIsAdmin(false);
        setAdminRole(null);
        setCheckingAdmin(false);
        setAuthReady(true);
        return;
      }

      setCheckingAdmin(true);
      try {
        if (
          nextUser.emailVerified &&
          nextUser.email && BOOTSTRAPPED_ADMIN_EMAILS.has(nextUser.email.toLowerCase())
        ) {
          setFirebaseAdminSession(true);
          setIsAdmin(true);
          setAdminRole('super_admin');
        } else if (nextUser.emailVerified) {
          const path = `admins/${nextUser.uid}`;
          try {
            const snap = await getDoc(doc(db, 'admins', nextUser.uid));
            if (snap.exists()) {
              const data = snap.data() as { role?: AdminRole };
              const role = data.role;
              if (role === 'super_admin' || role === 'admin' || role === 'editor') {
                setFirebaseAdminSession(true);
                setIsAdmin(true);
                setAdminRole(role);
              } else {
                setFirebaseAdminSession(false);
                setIsAdmin(false);
                setAdminRole(null);
              }
            } else {
              setFirebaseAdminSession(false);
              setIsAdmin(false);
              setAdminRole(null);
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            if (msg.includes('Missing or insufficient permissions')) {
              handleFirestoreError(err, OperationType.GET, path);
            }
            setFirebaseAdminSession(false);
            setIsAdmin(false);
            setAdminRole(null);
          }
        } else {
          setFirebaseAdminSession(false);
          setIsAdmin(false);
          setAdminRole(null);
        }
      } finally {
        setCheckingAdmin(false);
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  }, []);

  const signOutFirebase = useCallback(async () => {
    await signOut(auth);
  }, []);

  const value = useMemo<FirebaseContextValue>(
    () => ({
      user,
      authReady,
      isAdmin,
      adminRole,
      checkingAdmin,
      signInWithGoogle,
      signOutFirebase,
    }),
    [user, authReady, isAdmin, adminRole, checkingAdmin, signInWithGoogle, signOutFirebase]
  );

  return <FirebaseContext.Provider value={value}>{children}</FirebaseContext.Provider>;
}

export function useFirebaseAuth() {
  return useContext(FirebaseContext);
}
