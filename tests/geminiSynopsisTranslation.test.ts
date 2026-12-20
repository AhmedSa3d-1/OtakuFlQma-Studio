import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  createTranslationRateLimiter,
  DEFAULT_GEMINI_TRANSLATE_MODEL,
  FALLBACK_GEMINI_TRANSLATE_MODEL,
  MAX_SOURCE_DESCRIPTION_LENGTH,
  resolveConfiguredTranslationModel,
  translateAnimeMetadataToArabic,
  TranslateServiceError,
  validateArabicSynopsisOutput,
} from '../src/server/translate';
import { verifyFirebaseAdminIdToken } from '../src/server/firebaseAuth';
import {
  isTranslationSourceStale,
  validateReviewedArabicSynopsis,
} from '../src/components/admin/AdminAnimeManager';

function signTestJwt(
  payload: Record<string, unknown>,
  privateKeyPem: string,
  headerOverrides?: Record<string, unknown>
): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test-kid-1', ...headerOverrides })
  ).toString('base64url');
  const claims = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signingInput = `${header}.${claims}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const sig = signer.sign(privateKeyPem).toString('base64url');
  return `${signingInput}.${sig}`;
}

test('resolveConfiguredTranslationModel uses supported Flash models and rejects deprecated models', () => {
  assert.equal(resolveConfiguredTranslationModel(undefined), DEFAULT_GEMINI_TRANSLATE_MODEL);
  assert.equal(resolveConfiguredTranslationModel(''), DEFAULT_GEMINI_TRANSLATE_MODEL);
  assert.equal(
    resolveConfiguredTranslationModel('gemini-3.1-flash-lite'),
    'gemini-3.1-flash-lite'
  );
  assert.equal(resolveConfiguredTranslationModel('gemini-1.5-flash'), DEFAULT_GEMINI_TRANSLATE_MODEL);
  assert.equal(resolveConfiguredTranslationModel('gemini-2.0-flash'), DEFAULT_GEMINI_TRANSLATE_MODEL);
  assert.equal(resolveConfiguredTranslationModel('gemini-pro'), DEFAULT_GEMINI_TRANSLATE_MODEL);
  assert.equal(resolveConfiguredTranslationModel('invalid model!'), DEFAULT_GEMINI_TRANSLATE_MODEL);
});

test('translateAnimeMetadataToArabic generates natural Arabic synopsis without caching (supports fresh regeneration)', async () => {
  let callCount = 0;
  let capturedPrompt = '';
  let capturedSystem = '';
  let capturedModel = '';

  const deps = {
    sleepFn: async () => {},
    generateContentFn: async (params: {
      model: string;
      prompt: string;
      systemInstruction: string;
    }) => {
      callCount++;
      capturedModel = params.model;
      capturedPrompt = params.prompt;
      capturedSystem = params.systemInstruction;
      return JSON.stringify({
        arabicSynopsis:
          callCount === 1
            ? 'تنتقل كاهو هينوشيتا إلى مدرسة هاسونوسورا الثانوية للبنات، حيث تنضم إلى نادي الآيدول وتسعى مع زميلاتها لتحقيق أحلامهن على المسرح.'
            : 'تبدأ كاهو هينوشيتا عامها الدراسي في مدرسة هاسونوسورا، فتكتشف شغفها بالغناء ضمن نادي الآيدول وتخوض تحديات جماعية لتحقيق النجاح.',
      });
    },
  };

  const first = await translateAnimeMetadataToArabic(
    {
      target: 'synopsis',
      title: 'Love Live! Hasunosora Jogakuin School Idol Club',
      description:
        'Kaho Hinoshita enrolls at Hasunosora Girls High School and joins the school idol club alongside her classmates.',
      genres: ['Music', 'Slice of Life'],
    },
    deps
  );

  const second = await translateAnimeMetadataToArabic(
    {
      target: 'synopsis',
      title: 'Love Live! Hasunosora Jogakuin School Idol Club',
      description:
        'Kaho Hinoshita enrolls at Hasunosora Girls High School and joins the school idol club alongside her classmates.',
      genres: ['Music', 'Slice of Life'],
    },
    deps
  );

  assert.equal(callCount, 2, 'Regeneration must bypass caching and invoke Gemini freshly');
  assert.equal(capturedModel, DEFAULT_GEMINI_TRANSLATE_MODEL);
  assert.match(capturedPrompt, /العربية الفصحى/);
  assert.match(capturedPrompt, /حافظ على أسماء الشخصيات والأماكن/);
  assert.match(capturedPrompt, /Spoilers/);
  assert.match(capturedSystem, /Modern Standard Arabic/);
  assert.notEqual(first.arabicSynopsis, second.arabicSynopsis);
  assert.equal(
    first.sourceDescription,
    'Kaho Hinoshita enrolls at Hasunosora Girls High School and joins the school idol club alongside her classmates.'
  );
});

test('translateAnimeMetadataToArabic falls back to secondary Flash model on transient primary error', async () => {
  const modelsCalled: string[] = [];
  const result = await translateAnimeMetadataToArabic(
    {
      target: 'synopsis',
      title: 'Test Anime',
      description: 'A young adventurer sets off across a mysterious sea in search of lost ruins.',
    },
    {
      sleepFn: async () => {},
      generateContentFn: async ({ model }) => {
        modelsCalled.push(model);
        if (modelsCalled.length === 1) {
          throw new Error('503 SERVICE_UNAVAILABLE');
        }
        return JSON.stringify({
          arabicSynopsis:
            'ينطلق مغامر شاب في رحلة عبر بحر غامض بحثًا عن الآثار المفقودة واكتشاف أسرار الماضي.',
        });
      },
    }
  );

  assert.deepEqual(modelsCalled, [
    DEFAULT_GEMINI_TRANSLATE_MODEL,
    FALLBACK_GEMINI_TRANSLATE_MODEL,
  ]);
  assert.equal(result.modelUsed, FALLBACK_GEMINI_TRANSLATE_MODEL);
  assert.match(result.arabicSynopsis ?? '', /مغامر شاب/);
});

test('translateAnimeMetadataToArabic rejects missing or oversized English descriptions with clear Arabic errors', async () => {
  await assert.rejects(
    () =>
      translateAnimeMetadataToArabic(
        { target: 'synopsis', description: '   ' },
        { generateContentFn: async () => '{}' }
      ),
    (err: unknown) => {
      assert(err instanceof TranslateServiceError);
      assert.equal(err.status, 400);
      assert.equal(err.code, 'MISSING_DESCRIPTION');
      assert.match(err.message, /لا توجد نبذة إنجليزية/);
      return true;
    }
  );

  await assert.rejects(
    () =>
      translateAnimeMetadataToArabic(
        { target: 'synopsis', description: 'A'.repeat(MAX_SOURCE_DESCRIPTION_LENGTH + 1) },
        { generateContentFn: async () => '{}' }
      ),
    (err: unknown) => {
      assert(err instanceof TranslateServiceError);
      assert.equal(err.status, 400);
      assert.equal(err.code, 'DESCRIPTION_TOO_LONG');
      return true;
    }
  );
});

test('translateAnimeMetadataToArabic reports missing GEMINI_API_KEY, quota exhaustion, rate limits, and network failures cleanly', async () => {
  const previousKey = process.env.GEMINI_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    await assert.rejects(
      () =>
        translateAnimeMetadataToArabic({
          target: 'synopsis',
          description: 'A detailed anime story description for verification.',
        }),
      (err: unknown) => {
        assert(err instanceof TranslateServiceError);
        assert.equal(err.status, 503);
        assert.equal(err.code, 'MISSING_CONFIG');
        assert.match(err.message, /Settings > Secrets/);
        return true;
      }
    );
  } finally {
    if (previousKey !== undefined) process.env.GEMINI_API_KEY = previousKey;
    else delete process.env.GEMINI_API_KEY;
  }

  let quotaAttempts = 0;
  await assert.rejects(
    () =>
      translateAnimeMetadataToArabic(
        { target: 'synopsis', description: 'A hero awakens in an unknown fortress.' },
        {
          sleepFn: async () => {},
          generateContentFn: async () => {
            quotaAttempts++;
            throw new Error('429 RESOURCE_EXHAUSTED quota exceeded');
          },
        }
      ),
    (err: unknown) => {
      assert(err instanceof TranslateServiceError);
      assert.equal(err.status, 429);
      assert.equal(err.code, 'QUOTA_EXCEEDED');
      assert.match(err.message, /حصة الاستخدام/);
      return true;
    }
  );
  assert.equal(quotaAttempts, 1, 'Quota exhaustion must NOT retry or trigger fallback');

  let authAttempts = 0;
  await assert.rejects(
    () =>
      translateAnimeMetadataToArabic(
        { target: 'synopsis', description: 'A hero awakens in an unknown fortress.' },
        {
          sleepFn: async () => {},
          generateContentFn: async () => {
            authAttempts++;
            throw new Error('403 PERMISSION_DENIED API_KEY_INVALID');
          },
        }
      ),
    (err: unknown) => {
      assert(err instanceof TranslateServiceError);
      assert.equal(err.status, 403);
      assert.equal(err.code, 'INVALID_API_KEY');
      return true;
    }
  );
  assert.equal(authAttempts, 1, 'Authentication failure must NOT retry or trigger fallback');

  let invalidReqAttempts = 0;
  await assert.rejects(
    () =>
      translateAnimeMetadataToArabic(
        { target: 'synopsis', description: 'A hero awakens in an unknown fortress.' },
        {
          sleepFn: async () => {},
          generateContentFn: async () => {
            invalidReqAttempts++;
            throw new Error('400 INVALID_ARGUMENT malformed request');
          },
        }
      ),
    (err: unknown) => {
      assert(err instanceof TranslateServiceError);
      assert.equal(err.status, 400);
      assert.equal(err.code, 'INVALID_REQUEST');
      return true;
    }
  );
  assert.equal(invalidReqAttempts, 1, 'Invalid request must NOT retry or trigger fallback');

  let rateAttempts = 0;
  await assert.rejects(
    () =>
      translateAnimeMetadataToArabic(
        { target: 'synopsis', description: 'A hero awakens in an unknown fortress.' },
        {
          sleepFn: async () => {},
          generateContentFn: async () => {
            rateAttempts++;
            throw new Error('429 Too Many Requests rate limit');
          },
        }
      ),
    (err: unknown) => {
      assert(err instanceof TranslateServiceError);
      assert.equal(err.status, 429);
      assert.equal(err.code, 'RATE_LIMITED');
      return true;
    }
  );
  assert.equal(rateAttempts, 3, 'Transient rate limit should attempt fallback retries');

  let networkAttempts = 0;
  await assert.rejects(
    () =>
      translateAnimeMetadataToArabic(
        { target: 'synopsis', description: 'A hero awakens in an unknown fortress.' },
        {
          sleepFn: async () => {},
          generateContentFn: async () => {
            networkAttempts++;
            throw new Error('fetch failed ECONNREFUSED');
          },
        }
      ),
    (err: unknown) => {
      assert(err instanceof TranslateServiceError);
      assert.equal(err.status, 502);
      assert.equal(err.code, 'NETWORK_ERROR');
      return true;
    }
  );
  assert.equal(networkAttempts, 3, 'Transient network failure should attempt fallback retries');
});

test('validateArabicSynopsisOutput rejects empty, JSON, Markdown, non-Arabic, leaked errors, and truncated outputs', () => {
  const source = 'Follows a young musician rebuilding her school band before the national contest.';

  for (const invalid of [
    '',
    '   ',
    '{"arabicSynopsis":"نص"}',
    '```json\n{"arabicSynopsis":"نص"}\n```',
    '**نبذة قصيرة عن العمل**',
    '# عنوان غير متوقع\nنبذة طويلة عن الأنمي والمدرسة',
    'Follows a young musician rebuilding her school band.',
    'Error PERMISSION_DENIED while translating نبذة الأنمي',
    'قصير',
  ]) {
    assert.throws(
      () => validateArabicSynopsisOutput(invalid, source),
      (err: unknown) => err instanceof TranslateServiceError && err.code === 'INVALID_RESPONSE',
      `Expected invalid response rejection for: ${invalid}`
    );
  }

  const valid = validateArabicSynopsisOutput(
    'تتابع القصة عازفة شابة تسعى لإعادة بناء فرقتها المدرسية قبل المسابقة الوطنية للموسيقى.',
    source
  );
  assert.match(valid, /عازفة شابة/);
});

test('createTranslationRateLimiter enforces per-admin request window and returns retryAfterSeconds', () => {
  let now = 10_000;
  const limiter = createTranslationRateLimiter({
    maxRequests: 2,
    windowMs: 60_000,
    nowFn: () => now,
  });

  assert.equal(limiter.check('admin-a').allowed, true);
  assert.equal(limiter.check('admin-a').allowed, true);
  const blocked = limiter.check('admin-a');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 60);

  // Separate admin bucket unaffected
  assert.equal(limiter.check('admin-b').allowed, true);

  // Window expiration restores quota
  now += 61_000;
  assert.equal(limiter.check('admin-a').allowed, true);
});

test('verifyFirebaseAdminIdToken validates signature, claims, email verification, and admin role', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const nowSec = 1_800_000_000;
  const projectId = 'elegant-informatics-t8gvj';
  const baseClaims = {
    aud: projectId,
    iss: `https://securetoken.google.com/${projectId}`,
    sub: 'uid-editor-123',
    iat: nowSec - 60,
    auth_time: nowSec - 60,
    exp: nowSec + 3600,
    email: 'editor@otakuflqma.com',
    email_verified: true,
    name: 'Editor One',
  };

  const editorJwt = signTestJwt(baseClaims, privateKey);
  const resEditor = await verifyFirebaseAdminIdToken(editorJwt, {
    projectId,
    nowSecFn: () => nowSec,
    getCertsFn: async () => ({ 'test-kid-1': publicKey }),
    lookupAdminRoleFn: async () => 'editor',
  });
  assert.equal(resEditor.status, 'authorized');
  if (resEditor.status === 'authorized') {
    assert.equal(resEditor.user.role, 'editor');
  }

  // Viewer role must be rejected
  const resViewer = await verifyFirebaseAdminIdToken(editorJwt, {
    projectId,
    nowSecFn: () => nowSec,
    getCertsFn: async () => ({ 'test-kid-1': publicKey }),
    lookupAdminRoleFn: async () => 'viewer',
  });
  assert.equal(resViewer.status, 'forbidden');

  // Unverified email must be rejected
  const unverifiedJwt = signTestJwt({ ...baseClaims, email_verified: false }, privateKey);
  const resUnverified = await verifyFirebaseAdminIdToken(unverifiedJwt, {
    projectId,
    nowSecFn: () => nowSec,
    getCertsFn: async () => ({ 'test-kid-1': publicKey }),
    lookupAdminRoleFn: async () => 'admin',
  });
  assert.equal(resUnverified.status, 'forbidden');

  // Expired JWT must be rejected
  const expiredJwt = signTestJwt({ ...baseClaims, exp: nowSec - 1 }, privateKey);
  const resExpired = await verifyFirebaseAdminIdToken(expiredJwt, {
    projectId,
    nowSecFn: () => nowSec,
    getCertsFn: async () => ({ 'test-kid-1': publicKey }),
    lookupAdminRoleFn: async () => 'admin',
  });
  assert.equal(resExpired.status, 'invalid');

  // Wrong audience must be rejected
  const wrongAudJwt = signTestJwt({ ...baseClaims, aud: 'other-project' }, privateKey);
  const resWrongAud = await verifyFirebaseAdminIdToken(wrongAudJwt, {
    projectId,
    nowSecFn: () => nowSec,
    getCertsFn: async () => ({ 'test-kid-1': publicKey }),
    lookupAdminRoleFn: async () => 'admin',
  });
  assert.equal(resWrongAud.status, 'invalid');
});

test('source-change protection and review validation block stale translations and empty/corrupt manual drafts', () => {
  assert.equal(
    isTranslationSourceStale('Original English description.', '  Original English description.  '),
    false
  );
  assert.equal(
    isTranslationSourceStale('Updated English description v2.', 'Original English description.'),
    true
  );

  assert.ok(validateReviewedArabicSynopsis('   ') !== null);
  assert.ok(validateReviewedArabicSynopsis('English only text') !== null);
  assert.ok(validateReviewedArabicSynopsis('{"arabicSynopsis":"نص"}') !== null);
  assert.equal(
    validateReviewedArabicSynopsis('نبذة عربية واضحة ومراجعة يدويًا قبل الحفظ.'),
    null
  );
});

test('AdminAnimeManager, server.ts, and client bundle preserve security, review-before-save, and anonymous voting', () => {
  const managerSource = fs.readFileSync(
    path.join(process.cwd(), 'src/components/admin/AdminAnimeManager.tsx'),
    'utf8'
  );
  const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  const apiSource = fs.readFileSync(path.join(process.cwd(), 'src/utils/api.ts'), 'utf8');
  const rulesSource = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');

  // UI trigger, review textarea, regeneration, cancellation, overwrite confirmation, stale warning
  assert.match(managerSource, /ترجمة النبذة للعربية باستخدام Gemini/);
  assert.match(managerSource, /data-testid="translate-synopsis-gemini-btn"/);
  assert.match(managerSource, /data-testid="gemini-translation-review"/);
  assert.match(managerSource, /data-testid="gemini-translation-draft"/);
  assert.match(managerSource, /data-testid="confirm-replace-arabic-synopsis"/);
  assert.match(managerSource, /data-testid="regenerate-gemini-translation-btn"/);
  assert.match(managerSource, /data-testid="cancel-gemini-translation-btn"/);
  assert.match(managerSource, /data-testid="apply-gemini-translation-btn"/);
  assert.match(managerSource, /data-testid="save-reviewed-synopsis-btn"/);
  assert.match(managerSource, /data-testid="gemini-stale-source-warning"/);

  // Explicit save uses existing updateAnimeSynopsisFields and never auto-saves in useEffect
  assert.match(managerSource, /updateAnimeSynopsisFields\(seasonKey,\s*formState\.animeId/);

  // Server route enforces auth + rate limiter + input limits
  assert.match(serverSource, /app\.post\('\/api\/admin\/translate-synopsis'/);
  assert.match(serverSource, /verifyAdminTokenSession\(token\)/);
  assert.match(serverSource, /verifyFirebaseAdminIdToken\(token\)/);
  assert.match(serverSource, /translateRateLimiter\.check/);
  assert.match(serverSource, /MAX_SOURCE_DESCRIPTION_LENGTH/);

  // Client code never imports @google/genai or reads GEMINI_API_KEY
  assert.equal(managerSource.includes('@google/genai'), false);
  assert.equal(apiSource.includes('@google/genai'), false);
  assert.equal(managerSource.includes('GEMINI_API_KEY'), false);
  assert.equal(apiSource.includes('GEMINI_API_KEY'), false);

  // Firestore rules & server routes keep anonymous voting intact and do not add translation collections
  assert.match(rulesSource, /match \/community_stats\/\{seasonKey\}/);
  assert.match(serverSource, /app\.post\('\/api\/community\/sync'/);
  assert.equal(rulesSource.includes('translations'), false);
});

test('translateAnimeMetadataToArabic supports target both with lightweight models and AdminReviewQuality wires all-seasons filter', async () => {
  let capturedModel = '';
  const deps = {
    generateContentFn: async (params: { model: string }) => {
      capturedModel = params.model;
      return JSON.stringify({
        arabicTitle: 'سولو ليفلينغ',
        arabicSynopsis: 'في عالم تظهر فيه بوابات الوحوش، يستيقظ أضعف صياد بقوة نظام غامض يرتقي به نحو القمة.',
      });
    },
  };

  const res = await translateAnimeMetadataToArabic(
    {
      target: 'both',
      title: 'Solo Leveling',
      description: 'In a world of monster dungeons, the weakest hunter discovers a mysterious system.',
    },
    { ...deps, modelOverride: 'gemini-3.5-flash-lite' }
  );

  assert.equal(capturedModel, 'gemini-3.5-flash-lite');
  assert.equal(res.arabicTitle, 'سولو ليفلينغ');
  assert.match(res.arabicSynopsis ?? '', /بوابات الوحوش/);

  const reviewQualitySrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/admin/AdminReviewQuality.tsx'),
    'utf8'
  );
  assert.match(reviewQualitySrc, /جميع المواسم \(شامل\)/);
  assert.match(reviewQualitySrc, /gemini-3\.5-flash-lite/);
  assert.match(reviewQualitySrc, /ترجمة تلقائية للكل/);
  assert.match(reviewQualitySrc, /translateAnimeMetadataWithGemini/);
});
