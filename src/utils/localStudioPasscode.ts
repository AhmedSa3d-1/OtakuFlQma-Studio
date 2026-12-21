const LOCAL_PASSCODE_HASH_KEY = 'otakuflqma_local_studio_passcode_hash_v1';
const LOCAL_STUDIO_SESSION_KEY = 'otakuflqma_local_studio_unlocked_v1';

async function sha256Hex(value: string): Promise<string> {
  const normalized = value.trim();
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const data = new TextEncoder().encode(`otakuflqma-studio:${normalized}`);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic lightweight fallback when SubtleCrypto is unavailable (e.g. non-HTTPS context)
  let h1 = 0xdeadbeef ^ normalized.length;
  let h2 = 0x41c6ce57 ^ normalized.length;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

function getBuildEnvPasscode(): string {
  const raw = import.meta.env?.VITE_STUDIO_PASSCODE;
  return typeof raw === 'string' ? raw.trim() : '';
}

export function hasLocalStudioPasscodeConfigured(): boolean {
  if (getBuildEnvPasscode().length >= 4) return true;
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.localStorage.getItem(LOCAL_PASSCODE_HASH_KEY));
  } catch {
    return false;
  }
}

export function isLocalStudioSessionActive(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(LOCAL_STUDIO_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function setLocalStudioSessionActive(active: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (active) {
      window.localStorage.setItem(LOCAL_STUDIO_SESSION_KEY, '1');
    } else {
      window.localStorage.removeItem(LOCAL_STUDIO_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function resetLocalStudioPasscode(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LOCAL_PASSCODE_HASH_KEY);
    window.localStorage.removeItem(LOCAL_STUDIO_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export async function setupLocalStudioPasscode(passcode: string): Promise<void> {
  const trimmed = passcode.trim();
  if (trimmed.length < 4) {
    throw new Error('يجب أن يتكون رمز الاستوديو المحلي من 4 أحرف أو أرقام على الأقل.');
  }
  const hash = await sha256Hex(trimmed);
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(LOCAL_PASSCODE_HASH_KEY, hash);
  }
  setLocalStudioSessionActive(true);
}

export async function verifyLocalStudioPasscode(passcode: string): Promise<boolean> {
  const trimmed = passcode.trim();
  if (!trimmed) return false;

  const envPass = getBuildEnvPasscode();
  if (envPass && trimmed === envPass) {
    setLocalStudioSessionActive(true);
    return true;
  }

  if (typeof window === 'undefined') return false;
  const storedHash = window.localStorage.getItem(LOCAL_PASSCODE_HASH_KEY);
  if (!storedHash) return false;

  const candidateHash = await sha256Hex(trimmed);
  if (candidateHash === storedHash) {
    setLocalStudioSessionActive(true);
    return true;
  }
  return false;
}
