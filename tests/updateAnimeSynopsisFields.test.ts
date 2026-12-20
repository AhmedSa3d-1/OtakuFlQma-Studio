import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { OperationType } from '../src/firebase/errors';
import {
  formatFirestoreWriteErrorMessage,
  updateAnimeSynopsisFields,
} from '../src/firebase/firestoreStore';

test('updateAnimeSynopsisFields updates ONLY arabicSynopsis, description, and updatedAt via updateDoc without changing clearedFields or other fields', async () => {
  const initialDoc: Record<string, unknown> = {
    seasonKey: 'WINTER_2027',
    animeId: 210157,
    titleRomaji: 'Love Live! Hasunosora Jogakuin School Idol Club',
    titleEnglish: null,
    arabicTitle: 'لاف لايف! نادي الآيدول بمدرسة هاسونوسورا للبنات',
    arabicSynopsis: null,
    description: null,
    datePrecision: 'exact',
    startYear: 2027,
    startMonth: 1,
    startDay: 10,
    weekday: 'sunday',
    episodes: 7,
    hidden: false,
    pinned: false,
    isDeleted: false,
    clearedFields: ['bannerImage'],
    updatedAt: '2026-11-24T21:29:51.000Z',
  };

  const docSnapshot = structuredClone(initialDoc);
  const SENTINEL_TIMESTAMP = { __type: 'serverTimestamp' };
  const SERVER_TIMESTAMP_ISO = '2026-11-25T23:50:00.000Z';

  let updateDocCalled = 0;
  let capturedPatchKeys: string[] = [];
  let capturedPatch: Record<string, unknown> = {};
  let getDocFromServerCalled = 0;
  let capturedPath = '';

  const result = await updateAnimeSynopsisFields(
    'WINTER_2027',
    210157,
    {
      arabicSynopsis: '  نبذة عربية موثّقة للسجل  ',
      description: '  Verified official synopsis  ',
    },
    {
      getCurrentUser: () => ({
        uid: 'admin-uid-1',
        email: 'mr.moataz.tawfik@gmail.com',
        emailVerified: true,
      }),
      checkIsAdmin: async () => true,
      docRefFactory: (seasonKey, animeId) => {
        capturedPath = `seasons_meta/${seasonKey}/anime/${animeId}`;
        return { path: capturedPath };
      },
      serverTimestampFn: () => SENTINEL_TIMESTAMP,
      updateDocFn: async (_ref, data) => {
        updateDocCalled++;
        capturedPatch = { ...data };
        capturedPatchKeys = Object.keys(data).sort();

        // Simulate Firestore partial updateDoc semantics (merge only the patch keys)
        for (const [k, v] of Object.entries(data)) {
          docSnapshot[k] = v === SENTINEL_TIMESTAMP ? SERVER_TIMESTAMP_ISO : v;
        }
      },
      getDocFromServerFn: async () => {
        getDocFromServerCalled++;
        return {
          exists: () => true,
          data: () => ({ ...docSnapshot }),
        };
      },
    }
  );

  assert.equal(capturedPath, 'seasons_meta/WINTER_2027/anime/210157');
  assert.equal(updateDocCalled, 1);
  assert.equal(getDocFromServerCalled, 1);
  assert.deepEqual(capturedPatchKeys, ['arabicSynopsis', 'description', 'updatedAt']);
  assert.equal(capturedPatch.updatedAt, SENTINEL_TIMESTAMP);
  assert.equal('clearedFields' in capturedPatch, false);

  // Verify returned verified result
  assert.deepEqual(result, {
    seasonKey: 'WINTER_2027',
    animeId: 210157,
    arabicSynopsis: 'نبذة عربية موثّقة للسجل',
    description: 'Verified official synopsis',
    updatedAt: SERVER_TIMESTAMP_ISO,
    verified: true,
  });

  // Verify every unrelated field in the stored document remained untouched
  for (const [key, value] of Object.entries(initialDoc)) {
    if (key === 'arabicSynopsis' || key === 'description' || key === 'updatedAt') continue;
    assert.deepEqual(
      docSnapshot[key],
      value,
      `Field "${key}" should NOT be modified by updateAnimeSynopsisFields`
    );
  }
});

test('updateAnimeSynopsisFields rejects unauthenticated or non-admin users before calling updateDoc and never asks for an ID token', async () => {
  let updateDocCalled = 0;

  await assert.rejects(
    () =>
      updateAnimeSynopsisFields(
        'WINTER_2027',
        210157,
        { arabicSynopsis: 'تجربة', description: 'Test' },
        {
          getCurrentUser: () => null,
          updateDocFn: async () => {
            updateDocCalled++;
          },
        }
      ),
    (err: Error) => {
      assert.doesNotMatch(err.message, /ID Token/i);
      assert.match(err.message, /Google|تسجيل الدخول/);
      return true;
    }
  );

  await assert.rejects(
    () =>
      updateAnimeSynopsisFields(
        'WINTER_2027',
        210157,
        { arabicSynopsis: 'تجربة', description: 'Test' },
        {
          getCurrentUser: () => ({
            uid: 'viewer-1',
            email: 'viewer@example.com',
            emailVerified: true,
          }),
          checkIsAdmin: async () => false,
          updateDocFn: async () => {
            updateDocCalled++;
          },
        }
      ),
    (err: Error) => {
      assert.match(err.message, /permission-denied/);
      assert.doesNotMatch(err.message, /ID Token/i);
      return true;
    }
  );

  assert.equal(updateDocCalled, 0);
});

test('updateAnimeSynopsisFields handles permission-denied via OperationType.UPDATE without bypassing rules and formats clear UI message', async () => {
  let handledOperation: OperationType | null = null;
  let handledPath: string | null = null;

  await assert.rejects(
    () =>
      updateAnimeSynopsisFields(
        'WINTER_2027',
        210157,
        { arabicSynopsis: 'تجربة', description: 'Test' },
        {
          getCurrentUser: () => ({
            uid: 'admin-uid-1',
            email: 'mr.moataz.tawfik@gmail.com',
            emailVerified: true,
          }),
          checkIsAdmin: async () => true,
          docRefFactory: (seasonKey, animeId) => ({ path: `seasons_meta/${seasonKey}/anime/${animeId}` }),
          updateDocFn: async () => {
            const err = Object.assign(new Error('Missing or insufficient permissions.'), {
              code: 'permission-denied',
            });
            throw err;
          },
          handleErrorFn: (err, op, p) => {
            handledOperation = op;
            handledPath = p;
            throw new Error(
              JSON.stringify({
                error: (err as Error).message,
                operationType: op,
                path: p,
              })
            );
          },
        }
      ),
    (err: Error) => {
      const uiMsg = formatFirestoreWriteErrorMessage(err);
      assert.match(uiMsg, /permission-denied/);
      assert.match(uiMsg, /Firestore/);
      return true;
    }
  );

  assert.equal(handledOperation, OperationType.UPDATE);
  assert.equal(handledPath, 'seasons_meta/WINTER_2027/anime/210157');
});

test('updateAnimeSynopsisFields fails explicitly if post-save server re-read does not match saved values', async () => {
  await assert.rejects(
    () =>
      updateAnimeSynopsisFields(
        'WINTER_2027',
        210157,
        { arabicSynopsis: 'النص الجديد', description: 'New synopsis' },
        {
          getCurrentUser: () => ({
            uid: 'admin-uid-1',
            email: 'mr.moataz.tawfik@gmail.com',
            emailVerified: true,
          }),
          checkIsAdmin: async () => true,
          docRefFactory: () => ({}),
          updateDocFn: async () => {},
          getDocFromServerFn: async () => ({
            exists: () => true,
            data: () => ({
              arabicSynopsis: 'قيمة مختلفة',
              description: 'New synopsis',
              updatedAt: '2026-11-25T23:50:00.000Z',
            }),
          }),
        }
      ),
    /تتطابق القيم الثلاث/
  );
});

test('AdminAnimeManager triggers updateAnimeSynopsisFields only on explicit button click and never inside useEffect', () => {
  const managerSource = fs.readFileSync(
    path.join(process.cwd(), 'src/components/admin/AdminAnimeManager.tsx'),
    'utf8'
  );
  assert.match(managerSource, /data-testid="save-synopsis-only-btn"/);
  assert.match(managerSource, /onClick=\{handleSaveSynopsisOnly\}/);
  const effectBlocks = managerSource.match(/useEffect\([\s\S]*?\n\s*\}, \[[^\]]*\]\);/g) || [];
  for (const block of effectBlocks) {
    assert.equal(
      block.includes('updateAnimeSynopsisFields') || block.includes('handleSaveSynopsisOnly'),
      false,
      'updateAnimeSynopsisFields must never run inside useEffect'
    );
  }
});
