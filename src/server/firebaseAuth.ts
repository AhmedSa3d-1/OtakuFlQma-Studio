import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AdminRole, AdminSessionUser } from '../types/anime';

const BOOTSTRAPPED_ADMIN_EMAILS = new Set([
  'mr.moataz.tawfik@gmail.com',
  'ahmed.sa3d.ahmed92@gmail.com',
]);
const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let cachedCerts: CertCache | null = null;
let cachedConfig: FirebaseAppletConfig | null = null;

function loadFirebaseAppletConfig(): FirebaseAppletConfig | null {
  if (cachedConfig) return cachedConfig;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Partial<FirebaseAppletConfig>;
    if (typeof raw.projectId !== 'string' || !raw.projectId.trim()) return null;
    cachedConfig = {
      projectId: raw.projectId.trim(),
      firestoreDatabaseId:
        typeof raw.firestoreDatabaseId === 'string' && raw.firestoreDatabaseId.trim()
          ? raw.firestoreDatabaseId.trim()
          : '(default)',
    };
    return cachedConfig;
  } catch {
    return null;
  }
}

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }
  const res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Google certs (${res.status})`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
  cachedCerts = {
    certs,
    expiresAt: now + maxAgeSec * 1000,
  };
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const jsonStr = Buffer.from(segment, 'base64url').toString('utf8');
    return JSON.parse(jsonStr) as T;
  } catch {
    return null;
  }
}

export interface FirebaseIdTokenClaims {
  aud?: unknown;
  iss?: unknown;
  sub?: unknown;
  exp?: unknown;
  iat?: unknown;
  auth_time?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
}

export type FirebaseAdminVerifyResult =
  | { status: 'authorized'; user: AdminSessionUser }
  | { status: 'forbidden' }
  | { status: 'invalid' };

export interface VerifyFirebaseAdminDeps {
  projectId?: string;
  firestoreDatabaseId?: string;
  getCertsFn?: () => Promise<Record<string, string>>;
  verifySignatureFn?: (signedContent: string, certPem: string, signature: Buffer) => boolean;
  lookupAdminRoleFn?: (
    uid: string,
    idToken: string,
    projectId: string,
    databaseId: string
  ) => Promise<AdminRole | null>;
  nowSecFn?: () => number;
}

async function lookupFirestoreAdminRole(
  uid: string,
  idToken: string,
  projectId: string,
  databaseId: string
): Promise<AdminRole | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/admins/${encodeURIComponent(uid)}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404 || res.status === 403 || res.status === 401) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`Firestore admin lookup failed (${res.status})`);
  }
  const doc = (await res.json()) as {
    fields?: {
      role?: { stringValue?: string };
    };
  };
  const role = doc?.fields?.role?.stringValue;
  if (role === 'super_admin' || role === 'admin' || role === 'editor' || role === 'viewer') {
    return role;
  }
  return null;
}

export async function verifyFirebaseAdminIdToken(
  idToken: string,
  deps?: VerifyFirebaseAdminDeps
): Promise<FirebaseAdminVerifyResult> {
  if (!idToken || typeof idToken !== 'string') {
    return { status: 'invalid' };
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    return { status: 'invalid' };
  }

  const config = loadFirebaseAppletConfig();
  const projectId = deps?.projectId ?? config?.projectId;
  const databaseId = deps?.firestoreDatabaseId ?? config?.firestoreDatabaseId ?? '(default)';
  if (!projectId) {
    return { status: 'invalid' };
  }

  const [headerSeg, payloadSeg, sigSeg] = parts;
  const header = decodeBase64UrlJson<{ alg?: unknown; kid?: unknown }>(headerSeg);
  const claims = decodeBase64UrlJson<FirebaseIdTokenClaims>(payloadSeg);
  if (!header || !claims) {
    return { status: 'invalid' };
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return { status: 'invalid' };
  }

  const nowSec = deps?.nowSecFn ? deps.nowSecFn() : Math.floor(Date.now() / 1000);
  if (
    typeof claims.exp !== 'number' ||
    claims.exp <= nowSec ||
    typeof claims.iat !== 'number' ||
    claims.iat > nowSec + 300 ||
    (typeof claims.auth_time === 'number' && claims.auth_time > nowSec + 300)
  ) {
    return { status: 'invalid' };
  }

  if (
    claims.aud !== projectId ||
    claims.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof claims.sub !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(claims.sub)
  ) {
    return { status: 'invalid' };
  }

  let certs: Record<string, string>;
  try {
    certs = deps?.getCertsFn ? await deps.getCertsFn() : await fetchGooglePublicCerts();
  } catch {
    return { status: 'invalid' };
  }

  const certPem = certs[header.kid];
  if (!certPem) {
    return { status: 'invalid' };
  }

  let signatureValid = false;
  try {
    const signatureBuf = Buffer.from(sigSeg, 'base64url');
    const signedContent = `${headerSeg}.${payloadSeg}`;
    if (deps?.verifySignatureFn) {
      signatureValid = deps.verifySignatureFn(signedContent, certPem, signatureBuf);
    } else {
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(signedContent);
      verifier.end();
      signatureValid = verifier.verify(certPem, signatureBuf);
    }
  } catch {
    signatureValid = false;
  }

  if (!signatureValid) {
    return { status: 'invalid' };
  }

  if (claims.email_verified !== true || typeof claims.email !== 'string' || !claims.email.trim()) {
    return { status: 'forbidden' };
  }

  const email = claims.email.trim();
  const displayName =
    typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim() : email;

  if (BOOTSTRAPPED_ADMIN_EMAILS.has(email.toLowerCase())) {
    return {
      status: 'authorized',
      user: {
        userId: 0,
        username: email,
        displayName,
        role: 'super_admin',
      },
    };
  }

  try {
    const role = deps?.lookupAdminRoleFn
      ? await deps.lookupAdminRoleFn(claims.sub, idToken, projectId, databaseId)
      : await lookupFirestoreAdminRole(claims.sub, idToken, projectId, databaseId);

    if (role === 'super_admin' || role === 'admin' || role === 'editor') {
      return {
        status: 'authorized',
        user: {
          userId: 0,
          username: email,
          displayName,
          role,
        },
      };
    }
    return { status: 'forbidden' };
  } catch {
    return { status: 'forbidden' };
  }
}
