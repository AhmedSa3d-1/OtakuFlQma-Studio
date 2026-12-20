import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { escapeCsvCell } from '../components/admin/adminTypes';
import {
  buildSeasonResponseFromFirestore,
  type FirestoreAnimeDoc,
  mergeFetchedItemIntoExistingFirestoreDoc,
  mergeImportedPatchWithExistingFirestoreDoc,
  normalizeImportedAnimeForFirestore,
} from '../firebase/firestoreStore';
import {
  hashPasscode,
  issueAdminToken,
  requireRole,
  verifyAdminTokenSession,
  verifyPasscodeHash,
} from './auth';
import { applyOverrides, getLocalSeasonSnapshot, getSeasonAnime } from './anilist';
import { isValidHttpLink, sanitizeHttpUrl, sanitizeLinkUrl } from './cmsAnalytics';
import {
  clearSeasonAnimeData,
  createAdminUser,
  db,
  deleteAdminUserById,
  getAdminSettings,
  getAnimeRecordsForSeason,
  getOrCreatePersistentSessionSecret,
  isSeasonVotingOpenNow,
  markAnimeDeleted,
  restoreDatabaseSnapshot,
  updateAdminSettings,
  upsertAnimeOverride,
  upsertAnimeRecord,
} from './db';

test('escapeCsvCell neutralizes spreadsheet formula prefixes and escapes quotes', () => {
  assert.equal(escapeCsvCell('=HYPERLINK("http://evil")'), '"\'=HYPERLINK(""http://evil"")"');
  assert.equal(escapeCsvCell('+1234'), '"\'+1234"');
  assert.equal(escapeCsvCell('-cmd'), '"\'-cmd"');
  assert.equal(escapeCsvCell('@SUM(A1:A2)'), '"\'@SUM(A1:A2)"');
  assert.equal(escapeCsvCell('Frieren "Season 2"'), '"Frieren ""Season 2"""');
});

test('sanitizeHttpUrl & sanitizeLinkUrl block dangerous schemes, SVG data URIs, and validate HTTP/HTTPS', () => {
  assert.equal(sanitizeLinkUrl('https://anilist.co/anime/123'), 'https://anilist.co/anime/123');
  assert.equal(sanitizeHttpUrl('http://example.com'), 'http://example.com/');
  assert.equal(sanitizeHttpUrl('/images/custom-poster.jpg'), '/images/custom-poster.jpg');
  assert.equal(sanitizeHttpUrl('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(sanitizeHttpUrl('data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4='), null);
  assert.equal(sanitizeLinkUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeLinkUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(isValidHttpLink('https://otakuflqma.example.com'), true);
  assert.equal(isValidHttpLink('javascript:void(0)'), false);
});

test('passcode hashing and HMAC token verification enforce RBAC properly and use persistent secret', () => {
  const secret1 = getOrCreatePersistentSessionSecret();
  const secret2 = getOrCreatePersistentSessionSecret();
  assert.ok(secret1.length >= 32);
  assert.equal(secret1, secret2);

  const hash = hashPasscode('secret-pass-99');
  assert.equal(verifyPasscodeHash('secret-pass-99', hash), true);
  assert.equal(verifyPasscodeHash('wrong-pass', hash), false);

  const token = issueAdminToken({
    userId: 0,
    username: 'tester_viewer',
    displayName: 'Test Viewer',
    role: 'viewer',
  });
  const session = verifyAdminTokenSession(token);
  assert.equal(session?.role, 'viewer');

  const middleware = requireRole(['super_admin', 'admin', 'editor']);
  let statusCode = 200;
  let nextCalled = false;
  const mockRes = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json() {
      return this;
    },
  };
  middleware(
    { headers: { authorization: `Bearer ${token}` } } as never,
    mockRes as never,
    () => {
      nextCalled = true;
    }
  );
  assert.equal(statusCode, 403);
  assert.equal(nextCalled, false);

  const editorToken = issueAdminToken({
    userId: 0,
    username: 'tester_editor',
    displayName: 'Test Editor',
    role: 'editor',
  });
  statusCode = 200;
  nextCalled = false;
  middleware(
    { headers: { authorization: `Bearer ${editorToken}` } } as never,
    mockRes as never,
    () => {
      nextCalled = true;
    }
  );
  assert.equal(statusCode, 200);
  assert.equal(nextCalled, true);
});

test('isSeasonVotingOpenNow checks season voting window cleanly', () => {
  const res = isSeasonVotingOpenNow('WINTER_2027');
  assert.equal(typeof res.open, 'boolean');
});

test('SQLite DB CRUD for custom anime records and RBAC users cleans up cleanly', () => {
  const testAnimeId = 999_888_777;
  try {
    upsertAnimeRecord({
      seasonKey: 'WINTER_2027',
      animeId: testAnimeId,
      isCustom: true,
      titleRomaji: 'Unit Test Anime',
      arabicTitle: 'أنمي اختبار الوحدة',
      reviewStatus: 'in_review',
      sourceMaterial: 'ORIGINAL',
      productionStatus: 'NOT_YET_RELEASED',
    });

    const rows = getAnimeRecordsForSeason('WINTER_2027');
    const found = rows.get(testAnimeId);
    assert.ok(found);
    assert.equal(found.arabic_title, 'أنمي اختبار الوحدة');
    assert.equal(found.review_status, 'in_review');

    markAnimeDeleted('WINTER_2027', testAnimeId);
    const afterMark = getAnimeRecordsForSeason('WINTER_2027').get(testAnimeId);
    assert.equal(afterMark?.is_deleted, 1);
  } finally {
    db.prepare('DELETE FROM anime_records WHERE anime_id = ?').run(testAnimeId);
    db.prepare('DELETE FROM anime_overrides WHERE anime_id = ?').run(testAnimeId);
  }

  const createdUser = createAdminUser({
    username: 'unit_test_editor',
    displayName: 'محرر اختبار',
    role: 'editor',
    passcodeHash: hashPasscode('unit-pass-123'),
  });
  try {
    assert.equal(createdUser.role, 'editor');
  } finally {
    deleteAdminUserById(createdUser.id);
  }
});

test('applyOverrides persists arabicTitle edits and respects explicit clearedFields without reverting to base/override', () => {
  const testAnimeId = 999_888_778;
  const seasonKey = 'WINTER_2027';
  const baseItem = {
    id: testAnimeId,
    title: {
      romaji: 'Seeded Regression Anime',
      english: 'Seeded Regression Anime EN',
      native: '回帰テスト',
    },
    arabicTitle: 'عنوان مبدئي قديم',
    arabicSynopsis: 'نبذة مبدئية قديمة',
    description: 'Original description',
    format: 'TV',
    category: 'new' as const,
    genres: ['Action'],
    studios: ['Studio Test'],
    startDate: { year: 2027, month: 1, day: 10 },
    datePrecision: 'exact' as const,
    weekday: 'sunday' as const,
    episodes: 12,
    episodesEstimated: false,
    season: 'WINTER' as const,
    seasonYear: 2027,
    status: 'NOT_YET_RELEASED',
    coverImage: 'https://example.com/cover.jpg',
    bannerImage: 'https://example.com/banner.jpg',
    popularity: 1000,
    nextAiringAt: null,
    hidden: false,
    pinned: false,
    broadcastOverride: null,
  };

  try {
    upsertAnimeRecord({
      seasonKey,
      animeId: testAnimeId,
      arabicTitle: 'الاسم العربي المعدل الجديد',
      arabicSynopsis: 'نبذة عربية محدثة من لوحة الإدارة',
      clearedFields: [],
    });

    const afterAdd = applyOverrides([baseItem], seasonKey, true).find((i) => i.id === testAnimeId);
    assert.ok(afterAdd);
    assert.equal(afterAdd.arabicTitle, 'الاسم العربي المعدل الجديد');
    assert.equal(afterAdd.arabicSynopsis, 'نبذة عربية محدثة من لوحة الإدارة');

    upsertAnimeOverride({
      seasonKey,
      animeId: testAnimeId,
      arabicTitle: 'قيمة قديمة في overrides',
    });
    upsertAnimeRecord({
      seasonKey,
      animeId: testAnimeId,
      arabicTitle: null,
      clearedFields: ['arabicTitle'],
    });

    const afterClear = applyOverrides([baseItem], seasonKey, true).find((i) => i.id === testAnimeId);
    assert.ok(afterClear);
    assert.equal(afterClear.arabicTitle, null);
    assert.equal(afterClear.arabicSynopsis, 'نبذة عربية محدثة من لوحة الإدارة');

    upsertAnimeRecord({
      seasonKey,
      animeId: testAnimeId,
      arabicTitle: 'الاسم العربي بعد الاستعادة',
      clearedFields: [],
    });

    const afterRestore = applyOverrides([baseItem], seasonKey, true).find((i) => i.id === testAnimeId);
    assert.ok(afterRestore);
    assert.equal(afterRestore.arabicTitle, 'الاسم العربي بعد الاستعادة');
  } finally {
    db.prepare('DELETE FROM anime_records WHERE anime_id = ?').run(testAnimeId);
    db.prepare('DELETE FROM anime_overrides WHERE anime_id = ?').run(testAnimeId);
  }
});

test('restoreDatabaseSnapshot strips unsafe URL schemes and SVG data URIs', () => {
  const testAnimeId = 999_888_779;
  const previousSettings = getAdminSettings();
  try {
    restoreDatabaseSnapshot({
      adminSettings: {
        activeSeason: previousSettings.activeSeason,
        nextSeason: previousSettings.nextSeason,
        customLogoUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      },
      animeRecords: [
        {
          season_key: 'WINTER_2027',
          anime_id: testAnimeId,
          title_romaji: 'Sanitized Restore Test',
          title_english: null,
          title_native: null,
          arabic_title: null,
          arabic_synopsis: null,
          description: null,
          cover_image: 'javascript:alert(1)',
          banner_image: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
          format: 'TV',
          category: 'new',
          genres_json: '[]',
          studios_json: '[]',
          start_year: 2027,
          start_month: 1,
          start_day: 1,
          date_precision: 'exact',
          weekday: 'friday',
          episodes: 12,
          episodes_estimated: 0,
          source_material: 'MANGA',
          production_status: 'NOT_YET_RELEASED',
          popularity: 100,
          score: null,
          official_site_url: 'javascript:void(0)',
          external_links_json: JSON.stringify([
            { label: 'Bad', url: 'javascript:alert(1)' },
            { label: 'Good', url: 'https://anilist.co/anime/1' },
          ]),
          broadcast_override: null,
          hidden: 0,
          pinned: 0,
          review_status: 'published',
          data_source: 'imported',
          last_verified_at: null,
          is_custom: 1,
          is_deleted: 0,
          cleared_fields_json: '[]',
          updated_at: new Date().toISOString(),
        },
      ],
    });

    const updatedSettings = getAdminSettings();
    assert.equal(updatedSettings.customLogoUrl, null);

    const restoredRow = getAnimeRecordsForSeason('WINTER_2027').get(testAnimeId);
    assert.ok(restoredRow);
    assert.equal(restoredRow.cover_image, null);
    assert.equal(restoredRow.banner_image, null);
    assert.equal(restoredRow.official_site_url, null);
    const parsedLinks = JSON.parse(restoredRow.external_links_json || '[]') as Array<{
      label: string;
      url: string;
    }>;
    assert.deepEqual(parsedLinks, [{ label: 'Good', url: 'https://anilist.co/anime/1' }]);
  } finally {
    db.prepare('DELETE FROM anime_records WHERE anime_id = ?').run(testAnimeId);
    updateAdminSettings({
      activeSeason: previousSettings.activeSeason,
      nextSeason: previousSettings.nextSeason,
      customLogoUrl: previousSettings.customLogoUrl,
    });
  }
});

test('clearSeasonAnimeData completely removes records, overrides, and resets cache for the specified season', () => {
  const testSeason = 'SUMMER_2099';
  const testAnimeId1 = 999901;
  const testAnimeId2 = 999902;

  try {
    upsertAnimeRecord({
      seasonKey: testSeason,
      animeId: testAnimeId1,
      titleRomaji: 'Summer Anime 1',
      titleEnglish: 'Summer Anime 1',
      category: 'new',
      isCustom: true,
    });
    upsertAnimeRecord({
      seasonKey: testSeason,
      animeId: testAnimeId2,
      titleRomaji: 'Summer Anime 2',
      titleEnglish: 'Summer Anime 2',
      category: 'sequel',
      isCustom: true,
    });
    upsertAnimeOverride({
      seasonKey: testSeason,
      animeId: testAnimeId1,
      arabicTitle: 'أنمي الصيف 1',
      hidden: true,
    });

    const beforeRecords = getAnimeRecordsForSeason(testSeason);
    assert.equal(beforeRecords.size, 2);

    const cleared = clearSeasonAnimeData(testSeason);
    assert.ok(cleared.deletedRecords >= 2);
    assert.ok(cleared.deletedOverrides >= 1);

    const afterRecords = getAnimeRecordsForSeason(testSeason);
    assert.equal(afterRecords.size, 0);

    const cacheRow = db
      .prepare('SELECT data_json FROM seasons_cache WHERE season_key = ?')
      .get(testSeason) as { data_json: string } | undefined;
    assert.equal(cacheRow?.data_json, '[]');
  } finally {
    clearSeasonAnimeData(testSeason);
  }
});

test('upsertAnimeRecord unblocks cleared arabicTitle when a non-null arabicTitle is imported and restoreDatabaseSnapshot supports AnimeItem schema', () => {
  const testSeason = 'FALL_2099';
  const testId = 999903;
  try {
    upsertAnimeRecord({
      seasonKey: testSeason,
      animeId: testId,
      titleRomaji: 'Cleared Field Anime',
      arabicTitle: null,
      clearedFields: ['arabicTitle'],
    });

    // Re-upserting without clearedFields arg must automatically remove 'arabicTitle' from clearedFields
    upsertAnimeRecord({
      seasonKey: testSeason,
      animeId: testId,
      arabicTitle: 'اسم عربي بعد التحديث',
    });

    const applied = applyOverrides([], testSeason, true).find((i) => i.id === testId);
    assert.ok(applied);
    assert.equal(applied.arabicTitle, 'اسم عربي بعد التحديث');

    // Now test AnimeItem-shaped payload in restoreDatabaseSnapshot
    clearSeasonAnimeData(testSeason);
    const restoreRes = restoreDatabaseSnapshot({
      animeRecords: [
        {
          id: testId,
          season: 'FALL',
          seasonYear: 2099,
          title: {
            romaji: 'Imported Romaji',
            english: 'Imported English',
            native: 'インポート',
          },
          arabicTitle: 'الاسم العربي المستورد',
          arabicSynopsis: 'نبذة عربية مستوردة',
          startDate: { year: 2099, month: 10, day: 5 },
          genres: ['Action'],
          studios: ['Test Studio'],
        } as never,
      ],
    });
    assert.equal(restoreRes.restoredRecords, 1);
    const restoredItem = applyOverrides([], testSeason, true).find((i) => i.id === testId);
    assert.ok(restoredItem);
    assert.equal(restoredItem.arabicTitle, 'الاسم العربي المستورد');
    assert.equal(restoredItem.arabicSynopsis, 'نبذة عربية مستوردة');
    assert.equal(restoredItem.title.english, 'Imported English');
  } finally {
    clearSeasonAnimeData(testSeason);
  }
});

test('normalizeImportedAnimeForFirestore parses exported AnimeItem season JSON with arabicTitle intact', () => {
  const filledPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/otakuflqma-winter_2027-anime_filled_8634f91c.json'
  );
  const sampleItems = JSON.parse(fs.readFileSync(filledPath, 'utf8')) as Array<
    Record<string, unknown>
  >;
  assert.ok(sampleItems.length > 0);

  const normalized = normalizeImportedAnimeForFirestore(sampleItems[0]);
  assert.ok(normalized);
  assert.equal(normalized.seasonKey, 'WINTER_2027');
  assert.equal(normalized.animeId, 177704);
  assert.equal(normalized.patch.arabicTitle, 'ماشل: السحر والعضلات – الموسم الثالث');
  assert.equal(
    normalized.patch.titleEnglish,
    'MASHLE: MAGIC AND MUSCLES The Tri-Magicathlon Divine Visionary Final Exam Arc'
  );
  assert.equal(normalized.patch.startYear, 2027);
  assert.equal(normalized.patch.startMonth, 1);
  assert.equal(normalized.patch.startDay, 9);
  assert.equal(normalized.patch.isDeleted, false);
});

test('all 4 static seed JSON files remain preserved on disk while disconnected from runtime season loading', async () => {
  const seasons = ['WINTER_2027', 'SPRING_2027', 'SUMMER_2027', 'FALL_2027'];
  for (const key of seasons) {
    const seedPath = path.resolve(process.cwd(), 'src', 'server', 'seed', `${key}.json`);
    assert.equal(fs.existsSync(seedPath), true, `Expected ${key}.json to remain preserved on disk`);

    // Clear any cached/DB entries only in test-safe way if none exist for WINTER/SPRING/SUMMER/FALL
    // Check getLocalSeasonSnapshot when cache is not populated for that season:
    const hasRecords = getAnimeRecordsForSeason(key).size > 0;
    const hasCache = Boolean(
      db.prepare('SELECT 1 FROM seasons_cache WHERE season_key = ?').get(key)
    );
    if (!hasRecords && !hasCache) {
      const snap = getLocalSeasonSnapshot(key, false);
      assert.equal(snap.items.length, 0, `getLocalSeasonSnapshot(${key}) must NOT fallback to seed JSON`);
      const seasonRes = await getSeasonAnime(key, { forceRefresh: false, includeHidden: false });
      assert.equal(seasonRes.items.length, 0, `getSeasonAnime(${key}) must NOT fallback to seed JSON`);
    }
  }
});

test('buildSeasonResponseFromFirestore keeps Arabic edits, hides hidden/deleted anime for visitors, and shows hidden anime for admins', () => {
  const fsRecords = new Map<number, FirestoreAnimeDoc>();
  const baseDoc = (overrides: Partial<FirestoreAnimeDoc>): FirestoreAnimeDoc => ({
    seasonKey: 'WINTER_2027',
    animeId: 1,
    titleRomaji: 'Visible Anime',
    titleEnglish: 'Visible Anime EN',
    titleNative: null,
    arabicTitle: 'أنمي ظاهر',
    arabicSynopsis: 'نبذة عربية',
    description: null,
    coverImage: null,
    bannerImage: null,
    format: 'TV',
    category: 'new',
    genres: ['Action'],
    studios: ['Studio A'],
    startYear: 2027,
    startMonth: 1,
    startDay: 10,
    datePrecision: 'exact',
    weekday: 'sunday',
    episodes: 12,
    episodesEstimated: false,
    sourceMaterial: 'MANGA',
    productionStatus: 'NOT_YET_RELEASED',
    popularity: 5000,
    score: 80,
    officialSiteUrl: null,
    externalLinks: [],
    broadcastOverride: null,
    hidden: false,
    pinned: true,
    reviewStatus: 'published',
    dataSource: 'manual',
    lastVerifiedAt: null,
    isCustom: false,
    isDeleted: false,
    clearedFields: [],
    updatedAt: '2026-11-24T12:00:00.000Z',
    ...overrides,
  });

  fsRecords.set(101, baseDoc({ animeId: 101, arabicTitle: 'العمل الأول', hidden: false, isDeleted: false }));
  fsRecords.set(102, baseDoc({ animeId: 102, arabicTitle: 'العمل المخفي', hidden: true, isDeleted: false }));
  fsRecords.set(103, baseDoc({ animeId: 103, arabicTitle: 'العمل المحذوف', hidden: true, isDeleted: true }));

  const visitorView = buildSeasonResponseFromFirestore('WINTER_2027', fsRecords, false);
  assert.deepEqual(visitorView.items.map((i) => i.id), [101]);
  assert.equal(visitorView.items[0].arabicTitle, 'العمل الأول');

  const adminView = buildSeasonResponseFromFirestore('WINTER_2027', fsRecords, true);
  assert.deepEqual(adminView.items.map((i) => i.id), [101, 102]);
  assert.equal(adminView.items[1].hidden, true);
  assert.equal(adminView.items[1].arabicTitle, 'العمل المخفي');
});

test('AniList/MAL fetch merge & JSON import merge never restore deleted/hidden anime or overwrite existing admin edits', () => {
  const existingHiddenDoc: FirestoreAnimeDoc = {
    seasonKey: 'WINTER_2027',
    animeId: 201,
    titleRomaji: 'Admin Romaji',
    titleEnglish: 'Admin English',
    titleNative: null,
    arabicTitle: 'عنوان إداري محفوظ',
    arabicSynopsis: 'نبذة إدارية محفوظة',
    description: null,
    coverImage: 'https://s4.anilist.co/custom.jpg',
    bannerImage: null,
    format: 'TV',
    category: 'sequel',
    genres: ['Action'],
    studios: ['Custom Studio'],
    startYear: 2027,
    startMonth: 1,
    startDay: 5,
    datePrecision: 'exact',
    weekday: 'tuesday',
    episodes: null,
    episodesEstimated: true,
    sourceMaterial: 'MANGA',
    productionStatus: 'NOT_YET_RELEASED',
    popularity: 9000,
    score: null,
    officialSiteUrl: null,
    externalLinks: [],
    broadcastOverride: 'كل ثلاثاء',
    hidden: true,
    pinned: true,
    reviewStatus: 'in_review',
    dataSource: 'manual',
    lastVerifiedAt: null,
    isCustom: false,
    isDeleted: false,
    clearedFields: ['description'],
  };

  const existingDeletedDoc: FirestoreAnimeDoc = {
    ...existingHiddenDoc,
    animeId: 202,
    isDeleted: true,
  };

  const incomingFromApi = {
    id: 201,
    title: { romaji: 'AniList Romaji', english: 'AniList English', native: 'JP' },
    arabicTitle: null,
    arabicSynopsis: null,
    description: 'AniList description should stay blocked because clearedFields includes description',
    format: 'TV',
    category: 'new' as const,
    genres: ['Comedy'],
    studios: ['AniList Studio'],
    startDate: { year: 2027, month: 2, day: 1 },
    datePrecision: 'exact' as const,
    weekday: 'monday' as const,
    episodes: 24,
    episodesEstimated: false,
    season: 'WINTER' as const,
    seasonYear: 2027,
    status: 'NOT_YET_RELEASED',
    coverImage: 'https://s4.anilist.co/other.jpg',
    bannerImage: null,
    popularity: 12000,
    nextAiringAt: null,
    hidden: false,
    pinned: false,
    broadcastOverride: null,
    score: 85,
    externalLinks: [{ label: 'MyAnimeList', url: 'https://myanimelist.net/anime/1' }],
  };

  // Deleted record must be skipped completely
  assert.equal(mergeFetchedItemIntoExistingFirestoreDoc(existingDeletedDoc, incomingFromApi), null);

  // Hidden + admin-edited record preserves hidden, pinned, arabicTitle, arabicSynopsis, broadcastOverride, and clearedFields
  const safeApiMerge = mergeFetchedItemIntoExistingFirestoreDoc(existingHiddenDoc, incomingFromApi);
  assert.ok(safeApiMerge);
  assert.equal(safeApiMerge.hidden, true);
  assert.equal(safeApiMerge.pinned, true);
  assert.equal(safeApiMerge.arabicTitle, 'عنوان إداري محفوظ');
  assert.equal(safeApiMerge.arabicSynopsis, 'نبذة إدارية محفوظة');
  assert.equal(safeApiMerge.broadcastOverride, 'كل ثلاثاء');
  assert.equal(safeApiMerge.reviewStatus, 'in_review');
  assert.equal(safeApiMerge.description, null); // respected clearedFields!
  assert.equal(safeApiMerge.episodes, 24); // filled missing enrichment field!
  assert.equal(safeApiMerge.score, 85); // filled missing enrichment field!

  // Manual JSON import protection
  assert.equal(
    mergeImportedPatchWithExistingFirestoreDoc(existingDeletedDoc, { hidden: false, isDeleted: false }),
    null
  );
  const safeImportMerge = mergeImportedPatchWithExistingFirestoreDoc(existingHiddenDoc, {
    arabicTitle: 'محاولة استبدال',
    hidden: false,
    pinned: false,
    isDeleted: false,
  });
  assert.ok(safeImportMerge);
  assert.equal(safeImportMerge.hidden, true);
  assert.equal(safeImportMerge.pinned, true);
  assert.equal(safeImportMerge.arabicTitle, 'عنوان إداري محفوظ');

  // Filling missing arabicTitle when existing record has null arabicTitle still works cleanly
  const unTranslatedDoc: FirestoreAnimeDoc = { ...existingHiddenDoc, arabicTitle: null, hidden: false };
  const filledImport = mergeImportedPatchWithExistingFirestoreDoc(unTranslatedDoc, {
    arabicTitle: 'الاسم العربي الجديد',
    hidden: false,
  });
  assert.equal(filledImport?.arabicTitle, 'الاسم العربي الجديد');
});





