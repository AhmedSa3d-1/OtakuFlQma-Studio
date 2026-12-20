import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AdminRole, AdminSessionUser } from '../types/anime';
import {
  countAdminUsers,
  createAdminUser,
  getAdminUserById,
  getAdminUserByUsername,
  getOrCreatePersistentSessionSecret,
  getStoredPasscodeHash,
  saveAdminPasscodeHash,
  updateAdminUserRecord,
} from './db';

export interface AuthenticatedRequest extends Request {
  adminUser?: AdminSessionUser;
}

function getSigningSecret(): string {
  return process.env.SESSION_SECRET || getOrCreatePersistentSessionSecret();
}

export function hasEnvPasscode(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

export function needsAdminSetup(): boolean {
  if (hasEnvPasscode()) return false;
  return !getStoredPasscodeHash() && countAdminUsers() === 0;
}

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscodeHash(passcode: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(passcode, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function timingSafeComparePlain(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr, 'utf8');
  const b = Buffer.from(bStr, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function authenticateAdminLogin(params: {
  username?: string;
  passcode: string;
}): AdminSessionUser | null {
  const passcode = params.passcode;
  const username = params.username?.trim().toLowerCase() || '';

  // 1. Named user login in admin_users table
  if (username) {
    const user = getAdminUserByUsername(username);
    if (user) {
      if (!user.is_active) return null;
      if (verifyPasscodeHash(passcode, user.passcode_hash)) {
        updateAdminUserRecord(user.id, { lastLoginAt: new Date().toISOString() });
        return {
          userId: user.id,
          username: user.username,
          displayName: user.display_name,
          role: user.role,
        };
      }
      // If username matches super_admin and env ADMIN_PASSCODE matches, allow env fallback
      if (user.role === 'super_admin' && hasEnvPasscode()) {
        if (timingSafeComparePlain(passcode, process.env.ADMIN_PASSCODE!.trim())) {
          updateAdminUserRecord(user.id, { lastLoginAt: new Date().toISOString() });
          return {
            userId: user.id,
            username: user.username,
            displayName: user.display_name,
            role: user.role,
          };
        }
      }
      return null;
    }
  }

  // 2. Single-passcode env login (acts as Super Admin)
  if (hasEnvPasscode() && timingSafeComparePlain(passcode, process.env.ADMIN_PASSCODE!.trim())) {
    return {
      userId: 0,
      username: 'superadmin',
      displayName: 'المدير الرئيسي',
      role: 'super_admin',
    };
  }

  // 3. Legacy single stored passcode hash (or fallback to first active super_admin user)
  const stored = getStoredPasscodeHash();
  if (stored && verifyPasscodeHash(passcode, stored)) {
    const primaryUser = getAdminUserByUsername('admin') ?? getAdminUserByUsername('superadmin');
    if (primaryUser && primaryUser.is_active) {
      updateAdminUserRecord(primaryUser.id, { lastLoginAt: new Date().toISOString() });
      return {
        userId: primaryUser.id,
        username: primaryUser.username,
        displayName: primaryUser.display_name,
        role: primaryUser.role,
      };
    }
    return {
      userId: 0,
      username: 'admin',
      displayName: 'المدير الرئيسي',
      role: 'super_admin',
    };
  }

  // 4. Passcode-only attempt matching primary 'admin' user if user entered passcode without username
  if (!username) {
    const primaryAdmin = getAdminUserByUsername('admin');
    if (primaryAdmin && primaryAdmin.is_active && verifyPasscodeHash(passcode, primaryAdmin.passcode_hash)) {
      updateAdminUserRecord(primaryAdmin.id, { lastLoginAt: new Date().toISOString() });
      return {
        userId: primaryAdmin.id,
        username: primaryAdmin.username,
        displayName: primaryAdmin.display_name,
        role: primaryAdmin.role,
      };
    }
  }

  return null;
}

export function claimFirstRunAdminPasscode(params: {
  passcode: string;
  username?: string;
  displayName?: string;
}): AdminSessionUser | null {
  if (!needsAdminSetup()) {
    return null;
  }
  const trimmed = params.passcode.trim();
  if (trimmed.length < 4 || trimmed.length > 128) {
    return null;
  }

  const hash = hashPasscode(trimmed);
  saveAdminPasscodeHash(hash);

  const safeUsername =
    (params.username?.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'admin').slice(0, 32) ||
    'admin';
  const safeDisplay = params.displayName?.trim().slice(0, 60) || 'المدير الرئيسي';

  const created = createAdminUser({
    username: safeUsername,
    displayName: safeDisplay,
    role: 'super_admin',
    passcodeHash: hash,
  });

  return {
    userId: created.id,
    username: created.username,
    displayName: created.displayName,
    role: created.role,
  };
}

export function issueAdminToken(user: AdminSessionUser): string {
  const payload = Buffer.from(
    JSON.stringify({
      userId: user.userId,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      exp: Date.now() + 12 * 60 * 60 * 1000,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAdminTokenSession(token: string): AdminSessionUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');

  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      userId?: number;
      username?: string;
      displayName?: string;
      role?: string;
      exp?: number;
    };
    if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
      return null;
    }

    const validRoles: AdminRole[] = ['super_admin', 'admin', 'editor', 'viewer'];
    let role: AdminRole = validRoles.includes(parsed.role as AdminRole)
      ? (parsed.role as AdminRole)
      : parsed.role === 'admin'
        ? 'super_admin'
        : 'viewer';

    // Re-verify DB user status & latest role on every authenticated request
    if (typeof parsed.userId === 'number' && parsed.userId > 0) {
      const dbUser = getAdminUserById(parsed.userId);
      if (!dbUser || !dbUser.is_active) {
        return null;
      }
      role = dbUser.role;
      return {
        userId: dbUser.id,
        username: dbUser.username,
        displayName: dbUser.display_name,
        role,
      };
    }

    return {
      userId: 0,
      username: parsed.username || 'admin',
      displayName: parsed.displayName || 'المدير الرئيسي',
      role,
    };
  } catch {
    return null;
  }
}

export function verifyAdminToken(token: string): boolean {
  return verifyAdminTokenSession(token) !== null;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  return authHeader.slice('Bearer '.length).trim();
}

export function requireAdminAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const token = extractBearerToken(req);
  const session = token ? verifyAdminTokenSession(token) : null;
  if (!session) {
    res.status(401).json({ error: 'غير مصرح. يرجى تسجيل الدخول إلى لوحة الإدارة.' });
    return;
  }
  req.adminUser = session;
  next();
}

export function requireRole(allowedRoles: AdminRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    const session = token ? verifyAdminTokenSession(token) : null;
    if (!session) {
      res.status(401).json({ error: 'غير مصرح. يرجى تسجيل الدخول إلى لوحة الإدارة.' });
      return;
    }
    if (!allowedRoles.includes(session.role)) {
      res.status(403).json({ error: 'صلاحيات دورك الحالي لا تسمح بتنفيذ هذا الإجراء.' });
      return;
    }
    req.adminUser = session;
    next();
  };
}
