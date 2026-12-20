import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { auth, db } from './index';
import { OperationType, handleFirestoreError } from './errors';
import { isFirebaseAdminSignedIn, logActivityToFirestore } from './firestoreStore';
import {
  DEFAULT_STUDIO_STYLE,
  type SocialAspectPreset,
  type StudioFontPreset,
  type StudioLogoPosition,
  type StudioThemeId,
} from '../utils/socialStudioTypes';

export interface StudioPresetRecord {
  presetId: string;
  name: string;
  studioScope: 'post' | 'puzzle' | 'both';
  theme: StudioThemeId;
  accentHex: string;
  customBgStart: string;
  customBgEnd: string;
  gradientAngle: number;
  customBgImageUrl: string | null;
  overlayOpacity: number;
  fontPreset: StudioFontPreset;
  cardRadius: number;
  showLogo: boolean;
  logoPosition: StudioLogoPosition;
  showFooter: boolean;
  socialHandle: string;
  defaultAspect: SocialAspectPreset;
  createdByUid?: string;
  createdAt: string;
  updatedAt: string;
}

export type StudioQueueStatus = 'draft' | 'ready' | 'posted';

export interface StudioQueueItemRecord {
  itemId: string;
  title: string;
  studioKind: 'post' | 'puzzle';
  templateKind: string;
  seasonKey: string;
  aspect: SocialAspectPreset;
  status: StudioQueueStatus;
  scheduledDate: string | null;
  caption: string;
  animeTitles: string[];
  configJson: string;
  createdByUid?: string;
  createdAt: string;
  updatedAt: string;
}

const LOCAL_PRESETS_KEY = 'otakuflqma_studio_presets_v1';
const LOCAL_QUEUE_KEY = 'otakuflqma_studio_queue_v1';

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val.trim()) return val;
  return new Date().toISOString();
}

function makeDocId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function readLocalList<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeLocalList<T>(key: string, items: T[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export async function listStudioPresets(): Promise<StudioPresetRecord[]> {
  if (!isFirebaseAdminSignedIn()) {
    return readLocalList<StudioPresetRecord>(LOCAL_PRESETS_KEY);
  }
  const path = 'studio_presets';
  try {
    const snap = await getDocs(query(collection(db, 'studio_presets'), orderBy('updatedAt', 'desc')));
    const items: StudioPresetRecord[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        presetId: String(d.presetId || docSnap.id),
        name: String(d.name || 'إعداد محفوظ'),
        studioScope: (d.studioScope as 'post' | 'puzzle' | 'both') || 'both',
        theme: (d.theme as StudioThemeId) || 'crimson',
        accentHex: String(d.accentHex || DEFAULT_STUDIO_STYLE.accentHex),
        customBgStart: String(d.customBgStart || DEFAULT_STUDIO_STYLE.customBgStart),
        customBgEnd: String(d.customBgEnd || DEFAULT_STUDIO_STYLE.customBgEnd),
        gradientAngle: Number(d.gradientAngle ?? 135),
        customBgImageUrl: (d.customBgImageUrl as string | null) ?? null,
        overlayOpacity: Number(d.overlayOpacity ?? 0.44),
        fontPreset: (d.fontPreset as StudioFontPreset) || 'changa',
        cardRadius: Number(d.cardRadius ?? 18),
        showLogo: d.showLogo !== false,
        logoPosition: (d.logoPosition as StudioLogoPosition) || 'top_center',
        showFooter: d.showFooter !== false,
        socialHandle: String(d.socialHandle || '@OtakuFlQma'),
        defaultAspect: (d.defaultAspect as SocialAspectPreset) || 'portrait_4x5',
        createdByUid: String(d.createdByUid || ''),
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt),
      };
    });
    writeLocalList(LOCAL_PRESETS_KEY, items);
    return items;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('Missing or insufficient permissions')) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
    return readLocalList<StudioPresetRecord>(LOCAL_PRESETS_KEY);
  }
}

export async function saveStudioPreset(
  input: Omit<StudioPresetRecord, 'presetId' | 'createdAt' | 'updatedAt' | 'createdByUid'> & {
    presetId?: string;
  }
): Promise<StudioPresetRecord> {
  const presetId = (input.presetId || makeDocId('preset')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const now = new Date().toISOString();
  const normalizedBgUrl =
    input.customBgImageUrl && input.customBgImageUrl.length <= 250000 ? input.customBgImageUrl : null;

  const baseRecord: StudioPresetRecord = {
    presetId,
    name: input.name.trim().slice(0, 80) || 'تنسيق جديد',
    studioScope: input.studioScope,
    theme: input.theme.slice(0, 32) as StudioThemeId,
    accentHex: input.accentHex.slice(0, 16),
    customBgStart: input.customBgStart.slice(0, 16),
    customBgEnd: input.customBgEnd.slice(0, 16),
    gradientAngle: Math.max(0, Math.min(360, Math.round(input.gradientAngle))),
    customBgImageUrl: normalizedBgUrl,
    overlayOpacity: Math.max(0, Math.min(0.9, Number(input.overlayOpacity.toFixed(2)))),
    fontPreset: input.fontPreset,
    cardRadius: Math.max(0, Math.min(40, Math.round(input.cardRadius))),
    showLogo: Boolean(input.showLogo),
    logoPosition: input.logoPosition,
    showFooter: Boolean(input.showFooter),
    socialHandle: input.socialHandle.trim().slice(0, 60) || '@OtakuFlQma',
    defaultAspect: input.defaultAspect,
    createdAt: now,
    updatedAt: now,
  };

  if (!isFirebaseAdminSignedIn() || !auth.currentUser) {
    const existing = readLocalList<StudioPresetRecord>(LOCAL_PRESETS_KEY);
    const next = [baseRecord, ...existing.filter((p) => p.presetId !== presetId)];
    writeLocalList(LOCAL_PRESETS_KEY, next);
    return baseRecord;
  }

  const uid = auth.currentUser.uid;
  const path = `studio_presets/${presetId}`;
  try {
    const ref = doc(db, 'studio_presets', presetId);
    if (input.presetId) {
      await updateDoc(ref, {
        name: baseRecord.name,
        studioScope: baseRecord.studioScope,
        theme: baseRecord.theme,
        accentHex: baseRecord.accentHex,
        customBgStart: baseRecord.customBgStart,
        customBgEnd: baseRecord.customBgEnd,
        gradientAngle: baseRecord.gradientAngle,
        customBgImageUrl: baseRecord.customBgImageUrl,
        overlayOpacity: baseRecord.overlayOpacity,
        fontPreset: baseRecord.fontPreset,
        cardRadius: baseRecord.cardRadius,
        showLogo: baseRecord.showLogo,
        logoPosition: baseRecord.logoPosition,
        showFooter: baseRecord.showFooter,
        socialHandle: baseRecord.socialHandle,
        defaultAspect: baseRecord.defaultAspect,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        presetId: baseRecord.presetId,
        name: baseRecord.name,
        studioScope: baseRecord.studioScope,
        theme: baseRecord.theme,
        accentHex: baseRecord.accentHex,
        customBgStart: baseRecord.customBgStart,
        customBgEnd: baseRecord.customBgEnd,
        gradientAngle: baseRecord.gradientAngle,
        customBgImageUrl: baseRecord.customBgImageUrl,
        overlayOpacity: baseRecord.overlayOpacity,
        fontPreset: baseRecord.fontPreset,
        cardRadius: baseRecord.cardRadius,
        showLogo: baseRecord.showLogo,
        logoPosition: baseRecord.logoPosition,
        showFooter: baseRecord.showFooter,
        socialHandle: baseRecord.socialHandle,
        defaultAspect: baseRecord.defaultAspect,
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    void logActivityToFirestore({
      actionType: 'studio_preset_save',
      entityType: 'studio_preset',
      entityId: presetId,
      summary: `حفظ قالب تنسيق "${baseRecord.name}"`,
    });
    return { ...baseRecord, createdByUid: uid };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return baseRecord;
  }
}

export async function deleteStudioPreset(presetId: string): Promise<void> {
  const existing = readLocalList<StudioPresetRecord>(LOCAL_PRESETS_KEY);
  writeLocalList(LOCAL_PRESETS_KEY, existing.filter((p) => p.presetId !== presetId));

  if (!isFirebaseAdminSignedIn()) return;
  const path = `studio_presets/${presetId}`;
  try {
    await deleteDoc(doc(db, 'studio_presets', presetId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listStudioQueueItems(): Promise<StudioQueueItemRecord[]> {
  if (!isFirebaseAdminSignedIn()) {
    return readLocalList<StudioQueueItemRecord>(LOCAL_QUEUE_KEY);
  }
  const path = 'studio_queue';
  try {
    const snap = await getDocs(query(collection(db, 'studio_queue'), orderBy('updatedAt', 'desc')));
    const items: StudioQueueItemRecord[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        itemId: String(d.itemId || docSnap.id),
        title: String(d.title || 'منشور مجدول'),
        studioKind: (d.studioKind as 'post' | 'puzzle') || 'post',
        templateKind: String(d.templateKind || 'spotlight'),
        seasonKey: String(d.seasonKey || 'ALL_SEASONS'),
        aspect: (d.aspect as SocialAspectPreset) || 'portrait_4x5',
        status: (d.status as StudioQueueStatus) || 'draft',
        scheduledDate: (d.scheduledDate as string | null) ?? null,
        caption: String(d.caption || ''),
        animeTitles: Array.isArray(d.animeTitles) ? d.animeTitles.map(String) : [],
        configJson: String(d.configJson || '{}'),
        createdByUid: String(d.createdByUid || ''),
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt),
      };
    });
    writeLocalList(LOCAL_QUEUE_KEY, items);
    return items;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('Missing or insufficient permissions')) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
    return readLocalList<StudioQueueItemRecord>(LOCAL_QUEUE_KEY);
  }
}

export async function enqueueStudioItem(
  input: Omit<StudioQueueItemRecord, 'itemId' | 'createdAt' | 'updatedAt' | 'createdByUid'>
): Promise<StudioQueueItemRecord> {
  const itemId = makeDocId('qitem');
  const now = new Date().toISOString();
  const cleanRecord: StudioQueueItemRecord = {
    itemId,
    title: input.title.trim().slice(0, 140) || 'منشور استوديو',
    studioKind: input.studioKind,
    templateKind: input.templateKind.slice(0, 40),
    seasonKey: (input.seasonKey || 'ALL_SEASONS').slice(0, 40),
    aspect: input.aspect,
    status: input.status || 'ready',
    scheduledDate: input.scheduledDate ? input.scheduledDate.slice(0, 30) : null,
    caption: input.caption.slice(0, 2500),
    animeTitles: input.animeTitles.map((t) => t.slice(0, 160)).slice(0, 20),
    configJson: input.configJson.slice(0, 12000),
    createdAt: now,
    updatedAt: now,
  };

  if (!isFirebaseAdminSignedIn() || !auth.currentUser) {
    const existing = readLocalList<StudioQueueItemRecord>(LOCAL_QUEUE_KEY);
    writeLocalList(LOCAL_QUEUE_KEY, [cleanRecord, ...existing]);
    return cleanRecord;
  }

  const uid = auth.currentUser.uid;
  const path = `studio_queue/${itemId}`;
  try {
    await setDoc(doc(db, 'studio_queue', itemId), {
      itemId: cleanRecord.itemId,
      title: cleanRecord.title,
      studioKind: cleanRecord.studioKind,
      templateKind: cleanRecord.templateKind,
      seasonKey: cleanRecord.seasonKey,
      aspect: cleanRecord.aspect,
      status: cleanRecord.status,
      scheduledDate: cleanRecord.scheduledDate,
      caption: cleanRecord.caption,
      animeTitles: cleanRecord.animeTitles,
      configJson: cleanRecord.configJson,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    void logActivityToFirestore({
      actionType: 'studio_queue_add',
      entityType: 'studio_queue',
      entityId: itemId,
      summary: `جدولة "${cleanRecord.title}" في طابور النشر`,
    });
    return { ...cleanRecord, createdByUid: uid };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
    return cleanRecord;
  }
}

export async function updateStudioQueueStatus(
  itemId: string,
  patch: { status?: StudioQueueStatus; scheduledDate?: string | null }
): Promise<void> {
  const existing = readLocalList<StudioQueueItemRecord>(LOCAL_QUEUE_KEY);
  const next = existing.map((item) =>
    item.itemId === itemId
      ? {
          ...item,
          status: patch.status ?? item.status,
          scheduledDate:
            patch.scheduledDate !== undefined ? patch.scheduledDate : item.scheduledDate,
          updatedAt: new Date().toISOString(),
        }
      : item
  );
  writeLocalList(LOCAL_QUEUE_KEY, next);

  if (!isFirebaseAdminSignedIn()) return;
  const path = `studio_queue/${itemId}`;
  try {
    const updatePayload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.status !== undefined) updatePayload.status = patch.status;
    if (patch.scheduledDate !== undefined) updatePayload.scheduledDate = patch.scheduledDate;
    await updateDoc(doc(db, 'studio_queue', itemId), updatePayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteStudioQueueItem(itemId: string): Promise<void> {
  const existing = readLocalList<StudioQueueItemRecord>(LOCAL_QUEUE_KEY);
  writeLocalList(LOCAL_QUEUE_KEY, existing.filter((i) => i.itemId !== itemId));

  if (!isFirebaseAdminSignedIn()) return;
  const path = `studio_queue/${itemId}`;
  try {
    await deleteDoc(doc(db, 'studio_queue', itemId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
