import firebaseConfig from '../../firebase-applet-config.json';

type FirestoreRestValue = {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number | string;
  timestampValue?: string;
  stringValue?: string;
  bytesValue?: string;
  referenceValue?: string;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
};

interface FirestoreRestDocument {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
}

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

export function isFirestoreTransientNetworkError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('unavailable') ||
    msg.includes("didn't respond") ||
    msg.includes('timeout') ||
    msg.includes('failed to fetch') ||
    msg.includes('could not reach')
  );
}

export function decodeFirestoreRestValue(value: FirestoreRestValue | undefined): unknown {
  if (!value || typeof value !== 'object') return null;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return Boolean(value.booleanValue);
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('timestampValue' in value) return String(value.timestampValue);
  if ('stringValue' in value) return String(value.stringValue);
  if ('bytesValue' in value) return String(value.bytesValue);
  if ('referenceValue' in value) return String(value.referenceValue);
  if ('arrayValue' in value) {
    const items = value.arrayValue?.values;
    return Array.isArray(items) ? items.map((entry) => decodeFirestoreRestValue(entry)) : [];
  }
  if ('mapValue' in value) {
    return decodeFirestoreRestFields(value.mapValue?.fields);
  }
  return null;
}

export function decodeFirestoreRestFields(
  fields?: Record<string, FirestoreRestValue>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [key, rawValue] of Object.entries(fields)) {
    out[key] = decodeFirestoreRestValue(rawValue);
  }
  return out;
}

function extractDocId(name?: string): string {
  if (!name) return '';
  const parts = name.split('/');
  return parts[parts.length - 1] || '';
}

function buildRestUrl(path: string): string {
  const clean = path.replace(/^\/+/, '');
  const sep = clean.includes('?') ? '&' : '?';
  return `${FIRESTORE_REST_BASE}/${clean}${sep}key=${encodeURIComponent(firebaseConfig.apiKey)}`;
}

function makeTimeoutSignal(timeoutMs: number): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(timeoutMs);
  }
  return undefined;
}

export async function checkFirestoreRestReachable(timeoutMs = 5000): Promise<boolean> {
  try {
    const res = await fetch(buildRestUrl('test/connection'), {
      method: 'GET',
      cache: 'no-store',
      signal: makeTimeoutSignal(timeoutMs),
    });
    // Any rules/data response from Firestore (200, 403, 404) confirms backend reachability.
    return res.status === 200 || res.status === 403 || res.status === 404;
  } catch {
    return false;
  }
}

export async function restGetPublicDocument(
  docPath: string,
  timeoutMs = 6000
): Promise<{ exists: boolean; id: string; data: Record<string, unknown> }> {
  const res = await fetch(buildRestUrl(docPath), {
    method: 'GET',
    cache: 'no-store',
    signal: makeTimeoutSignal(timeoutMs),
  });

  if (res.status === 404) {
    return { exists: false, id: extractDocId(docPath), data: {} };
  }
  if (res.status === 403) {
    throw new Error('Missing or insufficient permissions.');
  }
  if (!res.ok) {
    throw new Error(`Firestore REST GET failed with HTTP ${res.status}`);
  }

  const docJson = (await res.json()) as FirestoreRestDocument;
  return {
    exists: true,
    id: extractDocId(docJson.name) || extractDocId(docPath),
    data: decodeFirestoreRestFields(docJson.fields),
  };
}

export async function restRunPublicQuery(
  parentDocPath: string,
  structuredQuery: Record<string, unknown>,
  timeoutMs = 7000
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const cleanParent = parentDocPath.replace(/^\/+|\/+$/g, '');
  const endpoint = cleanParent ? `${cleanParent}:runQuery` : ':runQuery';
  const url = `${FIRESTORE_REST_BASE}${endpoint.startsWith(':') ? '' : '/'}${endpoint}?key=${encodeURIComponent(firebaseConfig.apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery }),
    cache: 'no-store',
    signal: makeTimeoutSignal(timeoutMs),
  });

  if (res.status === 403) {
    throw new Error('Missing or insufficient permissions.');
  }
  if (!res.ok) {
    throw new Error(`Firestore REST query failed with HTTP ${res.status}`);
  }

  const rows = (await res.json()) as Array<{ document?: FirestoreRestDocument }>;
  const docs: Array<{ id: string; data: Record<string, unknown> }> = [];
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (!row?.document) continue;
      docs.push({
        id: extractDocId(row.document.name),
        data: decodeFirestoreRestFields(row.document.fields),
      });
    }
  }
  return docs;
}
